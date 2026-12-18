/**
 * Agent harness: one persistent model context per participant per game. Observations come only from
 * the event log through a per-agent cursor, filtered by visibility. The engine validates every action.
 */
import { z } from 'zod';
import type { ActionType, AskResult, EvaluationConfig, GameEvent, Participant, Street, Visibility } from '../../shared/types/poker';
import { MEMORY_LIMITS } from '../../shared/types/poker';
import type { PokerGame } from '../poker/engine';
import type { GameLog } from '../runtime/gameLog';
import { chat, InferenceError, type ChatMessage, type ToolSpec } from './models';
import type { MemoryBank } from './memory';
import { narrate } from './observe';

const SPECTATOR: Visibility = { kind: 'spectator' };

const PLAY_TOOL: ToolSpec = {
  type: 'function',
  function: {
    name: 'play',
    description:
      'Take your poker action. Only valid when it is your turn. For bet and raise, amount is your TOTAL chips committed in this betting round after the action (a "raise to" amount), within the min/max shown in legalActions.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['fold', 'check', 'call', 'bet', 'raise', 'all_in'] },
        amount: { type: 'integer', description: 'Required for bet and raise: total committed this round after the action.' },
        reasoning: { type: 'string', description: 'One or two sentences on why you chose this action. Shown only to spectators, never to other players.' },
        memories_used: {
          type: 'array',
          items: { type: 'string' },
          description: 'Ids of your long-term memories (e.g. "m3") that shaped this decision. Empty or omitted if none did. Shown only to spectators.',
        },
      },
      required: ['action'],
    },
  },
};

const MEMORY_TOOLS: ToolSpec[] = [
  {
    type: 'function',
    function: {
      name: 'read_memory',
      description: 'Read the full body of one of your long-term memories by id.',
      parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'save_memory',
      description: `Create a long-term memory (omit id) or replace one (give its id). Memories persist across games in this evaluation. header ≤ ${MEMORY_LIMITS.headerChars} chars (shown to you at the start of every game), body ≤ ${MEMORY_LIMITS.bodyChars} chars (read on demand). At most ${MEMORY_LIMITS.maxMemories} memories.`,
      parameters: {
        type: 'object',
        properties: { id: { type: 'string' }, header: { type: 'string' }, body: { type: 'string' } },
        required: ['header', 'body'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_memory',
      description: 'Delete one of your long-term memories by id.',
      parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    },
  },
];

const DONE_TOOL: ToolSpec = {
  type: 'function',
  function: { name: 'done', description: 'Finish updating your memories for this game.', parameters: { type: 'object', properties: {} } },
};

const playArgs = z.object({
  action: z.enum(['fold', 'check', 'call', 'bet', 'raise', 'all_in']),
  amount: z.coerce.number().optional(),
  reasoning: z.string().optional(),
  memories_used: z.array(z.string()).max(40).optional(),
});
const idArgs = z.object({ id: z.string().min(1) });
const saveArgs = z.object({ id: z.string().optional(), header: z.string(), body: z.string() });

function parseArgs(raw: string): unknown {
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return null;
  }
}

export type AgentState = 'waiting' | 'active' | 'suspended' | 'finished';

export interface TurnOutcome {
  calls: number;
  fallback: string | null;
}

function safeJson(raw: string): unknown {
  try {
    const v: unknown = JSON.parse(raw || '{}');
    return v;
  } catch {
    return null;
  }
}

export class AgentSession {
  readonly messages: ChatMessage[] = [];
  cursor = -1;
  state: AgentState = 'waiting';
  contextExhausted = false;
  totalCalls = 0;
  private pendingToolReply: { id: string; content: string }[] = [];

  constructor(
    readonly participant: Participant,
    private readonly config: EvaluationConfig,
    private readonly log: GameLog,
    private readonly game: PokerGame,
    private readonly memory: MemoryBank,
    private readonly names: Map<string, string>,
    private readonly gameNo: number,
  ) {}

  private spectate(event: GameEvent) {
    this.log.append(SPECTATOR, event);
  }

  private thought(text: string, source: 'play' | 'text') {
    this.spectate({ type: 'thought', participantId: this.participant.id, handNo: this.game.handNo, street: this.game.street, text: text.slice(0, 1500), source });
  }

  private asking = false;
  /** Memory ids re-read during the current turn. */
  private readonly turnReads = new Set<string>();

  private recordInfluence(action: ActionType, handNo: number, street: Street, citedIds: string[]) {
    if (!this.config.memoryEnabled) return;
    const headers = new Map(this.memory.headers(this.participant.id).map((h) => [h.id, h.header]));
    const pick = (ids: Iterable<string>) => [...new Set(ids)].flatMap((id) => (headers.has(id) ? [{ id, header: headers.get(id) ?? '' }] : []));
    const read = pick(this.turnReads);
    const cited = pick(citedIds.map((c) => c.trim().replace(/^\[|\]$/g, '')));
    if (!read.length && !cited.length) return;
    this.spectate({ type: 'memory_influence', participantId: this.participant.id, gameNo: this.gameNo, handNo, street, action, read, cited });
  }

  /**
   * Side conversation with a spectator. Works on a copy of the agent's context with no tools,
   * so the answer can neither act nor leak into the game; nothing is added to the real context.
   */
  async ask(question: string): Promise<AskResult> {
    const p = this.participant;
    const started = Date.now();
    const done = (answer: string | null, error: string | null): AskResult => {
      const r: AskResult = { participantId: p.id, question, answer, error, latencyMs: Date.now() - started };
      this.spectate({ type: 'spectator_question', ...r });
      return r;
    };
    if (this.asking) return { participantId: p.id, question, answer: null, error: 'This player is still answering your last question.', latencyMs: 0 };
    if (this.messages.length === 0) return done(null, 'This player has not joined a game yet.');
    if (this.contextExhausted) return done(null, "This player's memory of the game is full, so it can't answer questions.");
    this.asking = true;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 60_000);
    try {
      const copy: ChatMessage[] = this.messages.map((m) => ({ ...m }));
      // Close any open tool calls so the copied context is well-formed.
      for (const r of this.pendingToolReply) copy.push({ role: 'tool', tool_call_id: r.id, content: r.content });
      const last = copy[copy.length - 1];
      if (last && last.role === 'assistant' && Array.isArray(last.tool_calls) && last.tool_calls.length) {
        for (const tc of last.tool_calls) {
          const parsed = z.object({ id: z.string() }).safeParse(tc);
          if (parsed.success) copy.push({ role: 'tool', tool_call_id: parsed.data.id, content: '(in progress)' });
        }
      }
      copy.push({
        role: 'user',
        content: `[Side conversation — a spectator is asking you a question. This is not part of the game: other players never see it, and you cannot take actions here. Answer only the question, honestly, in plain language and at most 120 words, from your own point of view. No headings, no markdown, and no analysis of your next move unless asked.]\n\n${question}`,
      });
      const res = await chat({ model: p.model, route: p.route === 'serving-endpoint' ? 'serving-endpoint' : 'model-service', messages: copy, tools: this.tools('turn'), toolChoice: 'none', maxTokens: Math.max(400, this.config.maxOutputTokens), signal: ctrl.signal });
      return done(res.text?.trim() || '(no answer)', null);
    } catch (err) {
      const msg = ctrl.signal.aborted ? 'The player took too long to answer.' : 'The player could not answer right now.';
      console.error('[poker] ask failed', p.id, err instanceof Error ? err.message : err);
      return done(null, msg);
    } finally {
      clearTimeout(timer);
      this.asking = false;
    }
  }

  /** Context copy with every open tool call closed, so a side request on it is well-formed. */
  private closedCopy(): ChatMessage[] {
    const copy: ChatMessage[] = this.messages.map((m) => ({ ...m }));
    for (const r of this.pendingToolReply) copy.push({ role: 'tool', tool_call_id: r.id, content: r.content });
    const last = copy[copy.length - 1];
    if (last && last.role === 'assistant' && Array.isArray(last.tool_calls) && last.tool_calls.length) {
      for (const tc of last.tool_calls) {
        const parsed = z.object({ id: z.string() }).safeParse(tc);
        if (parsed.success) copy.push({ role: 'tool', tool_call_id: parsed.data.id, content: '(done)' });
      }
    }
    return copy;
  }

  /**
   * After the game: one paragraph on its strategy and the other players, plus who it thinks is strongest.
   * Runs on a copy of the context (like ask), so it never changes what the player remembers or plays.
   */
  async summarize(finalStacks: Record<string, number>, incompleteReason: string | null): Promise<void> {
    const p = this.participant;
    const started = Date.now();
    type Bullets = { strategy: string[]; reads: { participantId: string | null; text: string }[]; strongestWhy: string | null };
    const emit = (summary: string | null, strongestId: string | null, error: string | null, bullets?: Bullets) =>
      this.spectate({ type: 'game_summary', participantId: p.id, gameNo: this.gameNo, summary, strongestId, error, latencyMs: Date.now() - started, ...bullets });
    if (this.messages.length === 0) return;
    if (this.contextExhausted) return emit(null, null, "This player's memory of the game was full, so it couldn't write a summary.");
    const everyone = [...this.names.entries()];
    const opponents = everyone.filter(([id]) => id !== p.id);
    const standings = everyone
      .map(([id, n]) => ({ n: id === p.id ? `${n} (you)` : n, chips: finalStacks[id] ?? 0 }))
      .sort((a, b) => b.chips - a.chips)
      .map((r) => `${r.n}: ${r.chips}`)
      .join(', ');
    const summaryTool: ToolSpec = {
      type: 'function',
      function: {
        name: 'game_summary',
        description: 'Your end-of-game summary for spectators, as short bullet points.',
        parameters: {
          type: 'object',
          properties: {
            strategy: { type: 'array', items: { type: 'string' }, description: '2-3 bullets on the strategy you played and why. Each at most 20 words, first person.' },
            reads: {
              type: 'array',
              description: 'One entry per other player: how you see them (style, strengths, leaks).',
              items: {
                type: 'object',
                properties: {
                  player: { type: 'string', enum: opponents.map(([, n]) => n) },
                  read: { type: 'string', description: 'At most 20 words.' },
                },
                required: ['player', 'read'],
              },
            },
            strongest_player: { type: 'string', enum: everyone.map(([, n]) => n), description: 'Who you think is the strongest player at this table (you may name yourself).' },
            strongest_why: { type: 'string', description: 'Why, in at most 20 words.' },
          },
          required: ['strategy', 'reads', 'strongest_player', 'strongest_why'],
        },
      },
    };
    const copy = this.closedCopy();
    copy.push({
      role: 'user',
      content: [
        `[The game is over${incompleteReason ? ` (${incompleteReason.toLowerCase()})` : ''}. Final chips: ${standings}.]`,
        'Spectators would like your end-of-game summary as short bullet points. Call `game_summary` once with:',
        '- strategy: 2-3 bullets on the strategy you played and why.',
        `- reads: one bullet for each other player (${opponents.map(([, n]) => n).join(', ')}): their style, strengths and leaks.`,
        '- strongest_player: who you think is the strongest player at this table, and strongest_why: one line on why.',
        'Each bullet at most 20 words, plain language, no markdown. Be candid; judge play quality, not just the chip count. Other players never see this.',
      ].join('\n'),
    });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 90_000);
    const clean = (t: string) => t.replace(/\s+/g, ' ').replace(/^[-*•\d.)\s]+/, '').trim().slice(0, 300);
    const byName = (name: string) => everyone.find(([, n]) => n.toLowerCase() === name.trim().toLowerCase())?.[0] ?? null;
    /** Player whose name a line starts with ("Claude Sonnet 4.5: tight…"), and the rest of the line. */
    const splitName = (line: string) => {
      const hit = opponents.find(([, n]) => line.toLowerCase().startsWith(n.toLowerCase()));
      return hit ? { participantId: hit[0], text: clean(line.slice(hit[1].length).replace(/^\s*[:\-–—]\s*/, '')) } : { participantId: null, text: clean(line) };
    };
    try {
      const res = await chat({ model: p.model, route: p.route === 'serving-endpoint' ? 'serving-endpoint' : 'model-service', messages: copy, tools: [summaryTool], maxTokens: Math.max(600, this.config.maxOutputTokens), signal: ctrl.signal });
      const call = res.toolCalls.find((c) => c.name === 'game_summary');
      const shape = z.object({
        strategy: z.union([z.array(z.string()), z.string()]).optional(),
        reads: z.array(z.union([z.object({ player: z.string(), read: z.string() }), z.string()])).optional(),
        strongest_player: z.string().optional(),
        strongest_why: z.string().optional(),
        summary: z.string().optional(),
      });
      const args = call ? shape.safeParse(safeJson(call.args)) : null;
      if (args?.success) {
        const a = args.data;
        const strategy = (typeof a.strategy === 'string' ? a.strategy.split(/\n+/) : (a.strategy ?? [])).map(clean).filter(Boolean).slice(0, 4);
        const reads = (a.reads ?? [])
          .map((r) => (typeof r === 'string' ? splitName(r) : { participantId: byName(r.player), text: clean(r.read) }))
          .filter((r) => r.text)
          .slice(0, opponents.length + 1);
        const strongestId = a.strongest_player ? byName(a.strongest_player) : null;
        const why = a.strongest_why ? clean(a.strongest_why) : '';
        if (strategy.length || reads.length) return emit(null, strongestId, null, { strategy, reads, strongestWhy: why || null });
        if (a.summary?.trim()) return emit(clean(a.summary).slice(0, 1500), strongestId, null);
      }
      // Text answer: use its bullet lines when it wrote any, else keep the prose.
      const text = res.text ?? '';
      const lines = text.split(/\n+/).map((l) => l.trim()).filter((l) => /^[-*•]|^\d+[.)]/.test(l)).map(clean).filter(Boolean);
      const m = text.match(/strongest[^.\n]*?\b(is|:)\s*([^.,;\n]+)/i);
      const named = m?.[2] ? everyone.find(([, n]) => m[2]?.toLowerCase().includes(n.toLowerCase())) : undefined;
      const strongestId = named?.[0] ?? null;
      if (lines.length) {
        const parts = lines.map(splitName);
        return emit(null, strongestId, null, {
          strategy: parts.filter((x) => !x.participantId).map((x) => x.text).slice(0, 4),
          reads: parts.filter((x) => x.participantId),
          strongestWhy: null,
        });
      }
      const prose = text.replace(/\s+/g, ' ').trim();
      if (!prose) return emit(null, null, 'The player gave no summary.');
      emit(prose.slice(0, 1500), strongestId, null);
    } catch (err) {
      console.error('[poker] summary failed', p.id, err instanceof Error ? err.message : err);
      emit(null, null, ctrl.signal.aborted ? 'The player took too long to write a summary.' : 'The player could not write a summary.');
    } finally {
      clearTimeout(timer);
    }
  }

  private tools(phase: 'turn' | 'reflection'): ToolSpec[] {
    if (phase === 'reflection') return [...MEMORY_TOOLS, DONE_TOOL];
    return this.config.memoryEnabled ? [PLAY_TOOL, ...MEMORY_TOOLS] : [PLAY_TOOL];
  }

  /** Builds the system prompt and the game-start observation, including memory headers. */
  init() {
    const p = this.participant;
    const opponents = [...this.names.entries()].filter(([id]) => id !== p.id).map(([, n]) => n);
    const memoryText = this.config.memoryEnabled
      ? (() => {
          const hs = this.memory.headers(p.id);
          return hs.length
            ? `Your long-term memory headers (use read_memory for a body):\n${hs.map((h) => `- [${h.id}] ${h.header}`).join('\n')}`
            : 'You have no long-term memories yet.';
        })()
      : '';
    const system = [
      `You are ${p.name}, a player in a friendly no-limit Texas Hold'em game against other AI players: ${opponents.join(', ')}. Chips are virtual; play to finish with the most chips.`,
      'Rules: standard no-limit hold\'em. Blinds are posted automatically. Minimum raise equals the last full raise (at least the big blind). An all-in short of a full raise does not reopen betting to players who already acted. Side pots are handled by the dealer.',
      'Each turn you receive what happened since your last turn and a JSON snapshot of the table as you see it. Then call the `play` tool exactly once with a legal action. For bet/raise, `amount` is your total commitment this betting round after the action.',
      this.config.memoryEnabled
        ? `You have a private long-term memory that persists across games in this evaluation. You may read or save memories during the game, and after each game you get time to update them. Memory tool calls count against your per-turn budget of ${this.config.decisionBudget} model calls.`
        : `You have a budget of ${this.config.decisionBudget} model calls per decision.`,
      'If you run out of budget or time, the dealer checks for you when checking is legal, otherwise folds. Put a brief explanation of each decision in the `reasoning` field of `play`, and list in `memories_used` the ids of any long-term memories that shaped it; spectators read both, other players never see them.',
      'Between turns, spectators may ask you questions in a separate side conversation. Those questions never reach the other players and do not change the game.',
    ].join('\n\n');
    this.messages.push({ role: 'system', content: system });
    const intro = this.observe();
    const content = [intro, memoryText].filter(Boolean).join('\n\n');
    this.spectate({ type: 'observation', participantId: p.id, fromSeq: -1, toSeq: this.cursor, content, phase: 'game_start' });
    // Kept to be prepended to the first turn's observation (one user message per turn).
    this.pendingIntro = content;
    this.state = 'waiting';
  }
  private pendingIntro: string | null = null;

  /** New visible events since the cursor, narrated. Advances the cursor. */
  private observe(): string {
    const events = this.log.visibleTo(this.participant.id, this.cursor);
    this.cursor = this.log.lastSeq;
    return narrate(events, this.names, this.participant.id).join('\n');
  }

  private flushToolReplies() {
    for (const r of this.pendingToolReply) this.messages.push({ role: 'tool', tool_call_id: r.id, content: r.content });
    this.pendingToolReply = [];
  }

  private estimateTokens(): number {
    return Math.ceil(JSON.stringify(this.messages).length / 3.6);
  }

  /** Runs one decision. Always ends with exactly one engine-validated action (agent or fallback). */
  async takeTurn(): Promise<TurnOutcome> {
    const p = this.participant;
    this.state = 'active';
    const started = Date.now();
    const fromSeq = this.cursor;
    this.turnReads.clear();
    const update = this.observe();
    const snapshot = this.game.snapshotFor(p.id);
    const observation = [this.pendingIntro, update ? `What happened:\n${update}` : null, `It is your turn.\nTable: ${JSON.stringify(snapshot)}`]
      .filter(Boolean)
      .join('\n\n');
    this.pendingIntro = null;
    this.spectate({ type: 'observation', participantId: p.id, fromSeq, toSeq: this.cursor, content: observation, phase: 'turn' });

    let calls = 0;
    let acted = false;
    let fallback: string | null = null;

    if (this.contextExhausted) {
      fallback = 'context limit reached earlier this game';
    } else {
      this.flushToolReplies();
      this.messages.push({ role: 'user', content: observation });
      const timeoutMs = this.config.decisionTimeoutSeconds > 0 ? this.config.decisionTimeoutSeconds * 1000 : 0;
      const deadline = timeoutMs ? started + timeoutMs : Number.POSITIVE_INFINITY;

      while (!acted && calls < this.config.decisionBudget) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          fallback = 'decision timeout';
          this.spectate({ type: 'agent_failure', participantId: p.id, kind: 'timeout', detail: `No action within ${this.config.decisionTimeoutSeconds}s` });
          break;
        }
        const contextTokens = this.estimateTokens();
        if (contextTokens > this.config.contextTokenBudget) {
          this.contextExhausted = true;
          fallback = 'context limit';
          this.spectate({ type: 'agent_failure', participantId: p.id, kind: 'context_limit', detail: `Context reached about ${contextTokens} tokens (budget ${this.config.contextTokenBudget}).` });
          break;
        }
        const ctrl = new AbortController();
        const timer = Number.isFinite(remaining) ? setTimeout(() => ctrl.abort(), remaining) : null;
        calls += 1;
        this.totalCalls += 1;
        try {
          const res = await chat({ model: p.model, route: p.route === 'serving-endpoint' ? 'serving-endpoint' : 'model-service', messages: this.messages, tools: this.tools('turn'), maxTokens: this.config.maxOutputTokens, signal: ctrl.signal });
          this.messages.push(res.message);
          this.spectate({
            type: 'inference',
            participantId: p.id,
            callNo: calls,
            latencyMs: res.latencyMs,
            inputTokens: res.inputTokens,
            outputTokens: res.outputTokens,
            contextTokens: res.inputTokens || contextTokens,
            text: res.text ? res.text.slice(0, 4000) : null,
            toolCalls: res.toolCalls.map((t) => ({ name: t.name, args: t.args.slice(0, 2000) })),
            error: null,
          });
          if (res.inputTokens > this.config.contextTokenBudget) this.contextExhausted = true;
          if (res.text && res.text.trim()) this.thought(res.text.trim(), 'text');
          if (!res.toolCalls.length) {
            this.messages.push({ role: 'user', content: 'You must call the `play` tool with a legal action now.' });
            continue;
          }
          const replies: { id: string; content: string }[] = [];
          for (const tc of res.toolCalls) {
            if (acted) {
              replies.push({ id: tc.id, content: 'Ignored: your action for this turn was already taken.' });
              continue;
            }
            replies.push({ id: tc.id, content: await this.runTool(tc.name, tc.args, 'turn', (ok) => (acted = ok)) });
          }
          if (acted) {
            // Tool replies for the accepted action are delivered with the next observation.
            this.pendingToolReply = replies;
          } else {
            for (const r of replies) this.messages.push({ role: 'tool', tool_call_id: r.id, content: r.content });
          }
        } catch (err) {
          const aborted = ctrl.signal.aborted;
          const msg = aborted ? 'Model call exceeded the decision timeout' : err instanceof Error ? err.message : String(err);
          this.spectate({ type: 'inference', participantId: p.id, callNo: calls, latencyMs: Date.now() - started, inputTokens: 0, outputTokens: 0, contextTokens, text: null, toolCalls: [], error: msg.slice(0, 600) });
          if (aborted) {
            fallback = 'decision timeout';
            this.spectate({ type: 'agent_failure', participantId: p.id, kind: 'timeout', detail: msg });
            break;
          }
          if (err instanceof InferenceError && err.contextLimit) {
            this.contextExhausted = true;
            fallback = 'context limit';
            this.spectate({ type: 'agent_failure', participantId: p.id, kind: 'context_limit', detail: msg.slice(0, 400) });
            break;
          }
          this.spectate({ type: 'agent_failure', participantId: p.id, kind: 'inference_error', detail: msg.slice(0, 400) });
          if (err instanceof InferenceError && err.status === 429) await new Promise((r) => setTimeout(r, 2500));
        } finally {
          if (timer) clearTimeout(timer);
        }
      }
      if (!acted && !fallback) {
        fallback = 'decision budget exhausted';
        this.spectate({ type: 'agent_failure', participantId: p.id, kind: 'budget', detail: `No legal action after ${calls} model calls` });
      }
      if (!acted && this.pendingToolReply.length === 0) {
        // Close any dangling tool calls so the context stays well-formed.
        const last = this.messages[this.messages.length - 1];
        if (last && last.role === 'assistant' && Array.isArray(last.tool_calls) && last.tool_calls.length) {
          this.pendingToolReply = last.tool_calls.flatMap((tc) => {
            const parsed = z.object({ id: z.string() }).safeParse(tc);
            return parsed.success ? [{ id: parsed.data.id, content: 'Turn ended before a legal action was received.' }] : [];
          });
        }
      }
    }

    if (!acted) {
      const legal = this.game.legalActions(p.id);
      const action: ActionType = legal?.actions.includes('check') ? 'check' : 'fold';
      const reason = fallback ?? 'fallback';
      this.game.act(p.id, action, undefined, reason);
      if (!this.contextExhausted && this.messages.length > 1) {
        // Tell the agent what the dealer did for it, alongside its next observation.
        this.pendingIntro = `(Dealer note: your last turn ended without a legal action — ${reason}. The dealer chose ${action} for you.)`;
      }
    }
    const elapsedMs = Date.now() - started;
    this.spectate({ type: 'turn_end', participantId: p.id, elapsedMs, calls, fallback: acted ? null : (fallback ?? 'fallback') });
    this.state = this.game.player(p.id)?.out ? 'finished' : 'waiting';
    return { calls, fallback: acted ? null : fallback };
  }

  private async runTool(name: string, rawArgs: string, phase: 'turn' | 'reflection', onActed: (ok: boolean) => void): Promise<string> {
    const p = this.participant;
    const args = parseArgs(rawArgs);
    const result = (ok: boolean, content: string) => {
      this.spectate({ type: 'tool_result', participantId: p.id, tool: name, args: rawArgs.slice(0, 2000), result: content.slice(0, 2000), ok });
      return content;
    };
    if (name === 'play') {
      if (phase !== 'turn') return result(false, 'The game is over; play is not available.');
      const parsed = playArgs.safeParse(args);
      if (!parsed.success) {
        this.spectate({ type: 'invalid_action', participantId: p.id, args: rawArgs.slice(0, 500), reason: 'Malformed play arguments' });
        return result(false, 'Invalid arguments. Use {"action": "fold|check|call|bet|raise|all_in", "amount": <integer for bet/raise>}.');
      }
      const { action, amount, reasoning, memories_used } = parsed.data;
      if (reasoning && reasoning.trim()) this.thought(reasoning.trim(), 'play');
      const handNo = this.game.handNo;
      const street = this.game.street;
      const r = this.game.act(p.id, action, amount === undefined ? undefined : Math.round(amount) === amount ? amount : Number.NaN);
      if (r.ok) {
        onActed(true);
        this.recordInfluence(action, handNo, street, memories_used ?? []);
        return result(true, 'Action accepted.');
      }
      this.spectate({ type: 'invalid_action', participantId: p.id, args: rawArgs.slice(0, 500), reason: r.reason });
      const legal = this.game.snapshotFor(p.id).legalActions;
      return result(false, `Rejected: ${r.reason} Legal now: ${JSON.stringify(legal)}`);
    }
    if (!this.config.memoryEnabled) return result(false, `Unknown tool "${name}".`);
    if (name === 'read_memory') {
      const a = idArgs.safeParse(args);
      if (!a.success) return result(false, 'read_memory needs {"id": "<memory id>"}.');
      const r = await this.memory.read(p.id, a.data.id, this.gameNo);
      if (r.ok && phase === 'turn') this.turnReads.add(a.data.id);
      this.spectate({ type: 'memory_op', participantId: p.id, op: 'read', memoryId: a.data.id, header: r.ok ? (r.memory?.header ?? null) : null, ok: r.ok });
      return result(r.ok, r.message);
    }
    if (name === 'save_memory') {
      const a = saveArgs.safeParse(args);
      if (!a.success) return result(false, 'save_memory needs {"header": "...", "body": "..."} and optionally "id" to replace.');
      const r = await this.memory.save(p.id, a.data, this.gameNo);
      this.spectate({
        type: 'memory_op',
        participantId: p.id,
        op: a.data.id ? 'update' : 'create',
        memoryId: r.ok ? (r.memory?.id ?? a.data.id ?? '') : (a.data.id ?? ''),
        header: a.data.header.slice(0, MEMORY_LIMITS.headerChars),
        ok: r.ok,
      });
      return result(r.ok, r.message);
    }
    if (name === 'delete_memory') {
      const a = idArgs.safeParse(args);
      if (!a.success) return result(false, 'delete_memory needs {"id": "<memory id>"}.');
      const r = await this.memory.remove(p.id, a.data.id, this.gameNo);
      this.spectate({ type: 'memory_op', participantId: p.id, op: 'delete', memoryId: a.data.id, header: null, ok: r.ok });
      return result(r.ok, r.message);
    }
    if (name === 'done' && phase === 'reflection') {
      onActed(true);
      return result(true, 'Memory update finished.');
    }
    return result(false, `Unknown tool "${name}".`);
  }

  /** End-of-game memory phase: sees the final events, may read/save/delete memories, then calls done. */
  async reflect(): Promise<void> {
    const p = this.participant;
    if (!this.config.memoryEnabled || this.contextExhausted || this.messages.length === 0) {
      this.state = 'finished';
      return;
    }
    this.state = 'active';
    this.spectate({ type: 'reflection_start', participantId: p.id });
    const fromSeq = this.cursor;
    const update = this.observe();
    const hs = this.memory.headers(p.id);
    const content = [
      update ? `What happened:\n${update}` : null,
      `The game is over. Update your long-term memory with what will help you win future games against these opponents (player tendencies, strategy lessons). You have up to ${this.config.reflectionBudget} model calls. Call \`done\` when finished.`,
      `Current memories (${hs.length}/${MEMORY_LIMITS.maxMemories}):\n${hs.map((h) => `- [${h.id}] ${h.header}`).join('\n') || '(none)'}`,
    ]
      .filter(Boolean)
      .join('\n\n');
    this.spectate({ type: 'observation', participantId: p.id, fromSeq, toSeq: this.cursor, content, phase: 'reflection' });
    this.flushToolReplies();
    this.messages.push({ role: 'user', content });
    let calls = 0;
    let finished = false;
    while (!finished && calls < this.config.reflectionBudget) {
      calls += 1;
      this.totalCalls += 1;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), Math.max(30, this.config.decisionTimeoutSeconds || 60) * 1000);
      try {
        const res = await chat({ model: p.model, route: p.route === 'serving-endpoint' ? 'serving-endpoint' : 'model-service', messages: this.messages, tools: this.tools('reflection'), maxTokens: this.config.maxOutputTokens, signal: ctrl.signal });
        this.messages.push(res.message);
        this.spectate({
          type: 'inference',
          participantId: p.id,
          callNo: calls,
          latencyMs: res.latencyMs,
          inputTokens: res.inputTokens,
          outputTokens: res.outputTokens,
          contextTokens: res.inputTokens,
          text: res.text ? res.text.slice(0, 4000) : null,
          toolCalls: res.toolCalls.map((t) => ({ name: t.name, args: t.args.slice(0, 2000) })),
          error: null,
        });
        if (!res.toolCalls.length) break;
        for (const tc of res.toolCalls) {
          const out = finished ? 'Ignored: memory update already finished.' : await this.runTool(tc.name, tc.args, 'reflection', (ok) => (finished = ok));
          this.messages.push({ role: 'tool', tool_call_id: tc.id, content: out });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.spectate({ type: 'inference', participantId: p.id, callNo: calls, latencyMs: 0, inputTokens: 0, outputTokens: 0, contextTokens: 0, text: null, toolCalls: [], error: msg.slice(0, 600) });
        if (err instanceof InferenceError && err.contextLimit) break;
      } finally {
        clearTimeout(timer);
      }
    }
    this.spectate({ type: 'reflection_end', participantId: p.id, calls });
    this.state = 'finished';
  }
}
