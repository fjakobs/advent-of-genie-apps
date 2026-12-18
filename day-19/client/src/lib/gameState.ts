import type { ActionType, Card, GameEvent, Participant, StoredEvent, Street } from '../../../shared/types/poker';

export interface SeatState {
  id: string;
  name: string;
  seat: number;
  color: number;
  kind: Participant['kind'];
  model: string;
  stack: number;
  bet: number;
  hole: Card[];
  folded: boolean;
  allIn: boolean;
  out: boolean;
  lastAction: string | null;
  handName: string | null;
  /** The five cards that made this player's hand at showdown; empty otherwise. */
  best: Card[];
  won: number;
}

export interface TableState {
  gameNo: number;
  handNo: number;
  handsPerGame: number;
  smallBlind: number;
  bigBlind: number;
  street: Street;
  board: Card[];
  pot: number;
  buttonSeat: number;
  toAct: string | null;
  seats: SeatState[];
  ended: { winnerIds: string[]; incompleteReason: string | null } | null;
  lastSeq: number;
  /**
   * Every pot pushed to a winner this game (one entry per winner per pot). Kept across hands because
   * the next hand often starts in the same instant; the table animates each one once by its key.
   * `order` is the position within its hand, for staggering side pots and split pots.
   */
  awards: { key: string; handNo: number; participantId: string; amount: number; order: number }[];
}

const ACTION_LABEL: Record<ActionType, string> = { fold: 'Fold', check: 'Check', call: 'Call', bet: 'Bet', raise: 'Raise', all_in: 'All-in' };

export function actionLabel(e: Extract<GameEvent, { type: 'action' }>): string {
  if (e.action === 'bet' || e.action === 'raise' || e.action === 'all_in') return `${ACTION_LABEL[e.action]} ${e.roundTotal}`;
  if (e.action === 'call') return `Call ${e.chipsAdded}`;
  return ACTION_LABEL[e.action];
}

export function buildTable(events: StoredEvent[], participants: Participant[]): TableState | null {
  const byId = new Map(participants.map((p) => [p.id, p]));
  let t: TableState | null = null;
  const seat = (id: string) => t?.seats.find((s) => s.id === id);
  for (const { event: e, seq } of events) {
    if (e.type === 'game_start') {
      t = {
        gameNo: e.gameNo,
        handNo: 0,
        handsPerGame: e.handsPerGame,
        smallBlind: e.smallBlind,
        bigBlind: e.bigBlind,
        street: 'preflop',
        board: [],
        pot: 0,
        buttonSeat: 0,
        toAct: null,
        ended: null,
        lastSeq: seq,
        awards: [],
        seats: e.seats.map((s) => {
          const p = byId.get(s.participantId);
          return {
            id: s.participantId,
            name: s.name,
            seat: s.seat,
            color: p?.color ?? 1,
            kind: p?.kind ?? 'llm',
            model: p?.model ?? '',
            stack: s.stack,
            bet: 0,
            hole: [],
            folded: false,
            allIn: false,
            out: false,
            lastAction: null,
            handName: null,
            best: [],
            won: 0,
          };
        }),
      };
      continue;
    }
    if (!t) continue;
    t.lastSeq = seq;
    switch (e.type) {
      case 'hand_start':
        t.handNo = e.handNo;
        t.buttonSeat = e.buttonSeat;
        t.board = [];
        t.pot = 0;
        t.street = 'preflop';
        for (const s of t.seats) {
          s.stack = e.stacks[s.id] ?? s.stack;
          s.bet = 0;
          s.hole = [];
          s.folded = s.out;
          s.allIn = false;
          s.lastAction = null;
          s.handName = null;
          s.best = [];
          s.won = 0;
        }
        break;
      case 'hole_cards': {
        const s = seat(e.participantId);
        if (s) s.hole = e.cards;
        break;
      }
      case 'blind': {
        const s = seat(e.participantId);
        if (s) {
          s.stack -= e.amount;
          s.bet += e.amount;
          s.allIn = e.allIn;
          s.lastAction = e.blind === 'small' ? `SB ${e.amount}` : `BB ${e.amount}`;
        }
        t.pot += e.amount;
        break;
      }
      case 'action': {
        const s = seat(e.participantId);
        if (s) {
          s.stack = e.stackAfter;
          s.bet = e.roundTotal;
          s.allIn = e.allIn;
          if (e.action === 'fold') s.folded = true;
          s.lastAction = actionLabel(e);
        }
        t.pot = e.potAfter;
        break;
      }
      case 'street':
        t.street = e.street;
        t.board = e.board;
        t.pot = e.pot;
        for (const s of t.seats) {
          s.bet = 0;
          if (!s.folded && !s.allIn) s.lastAction = null;
        }
        break;
      case 'uncalled_return': {
        const s = seat(e.participantId);
        if (s) {
          s.stack += e.amount;
          s.bet = Math.max(0, s.bet - e.amount);
        }
        t.pot -= e.amount;
        break;
      }
      case 'showdown':
        for (const r of e.reveals) {
          const s = seat(r.participantId);
          if (s) {
            s.handName = r.handName;
            s.best = r.best;
          }
        }
        break;
      case 'pot_awarded':
        for (const w of e.winners) {
          if (w.amount > 0) {
            const hand = t.handNo;
            const order = t.awards.filter((a) => a.handNo === hand).length;
            t.awards.push({ key: `${t.gameNo}-${hand}-${seq}-${w.participantId}`, handNo: hand, participantId: w.participantId, amount: w.amount, order });
          }
          const s = seat(w.participantId);
          if (s) {
            s.stack += w.amount;
            s.won += w.amount;
          }
        }
        t.pot = Math.max(0, t.pot - e.amount);
        for (const s of t.seats) s.bet = 0;
        break;
      case 'eliminated': {
        const s = seat(e.participantId);
        if (s) s.out = true;
        break;
      }
      case 'hand_end':
        for (const s of t.seats) s.stack = e.stacks[s.id] ?? s.stack;
        t.toAct = null;
        break;
      case 'turn_start':
        t.toAct = e.participantId;
        break;
      case 'turn_end':
        t.toAct = null;
        break;
      case 'game_end':
        t.ended = { winnerIds: e.winnerIds, incompleteReason: e.incompleteReason };
        t.toAct = null;
        for (const s of t.seats) s.stack = e.stacks[s.id] ?? s.stack;
        break;
      default:
        break;
    }
  }
  return t;
}

/* ---------------- what each player saw and thought ---------------- */

export type MindItem =
  | { kind: 'saw'; seq: number; ts: number; content: string }
  | { kind: 'thought'; seq: number; ts: number; text: string; source: 'play' | 'text' | 'rule' }
  | { kind: 'call'; seq: number; ts: number; callNo: number; latencyMs: number; inputTokens: number; outputTokens: number; error: string | null; tools: string[] }
  | { kind: 'tool'; seq: number; ts: number; tool: string; args: string; result: string; ok: boolean }
  | { kind: 'acted'; seq: number; ts: number; label: string; fallback: string | null }
  | { kind: 'memory'; seq: number; ts: number; op: string; memoryId: string; header: string | null; ok: boolean }
  | { kind: 'problem'; seq: number; ts: number; detail: string; failure: string }
  | { kind: 'question'; seq: number; ts: number; question: string; answer: string | null; error: string | null; latencyMs: number };

export interface NoteInfluence {
  id: string;
  header: string;
  read: boolean;
  cited: boolean;
}

export interface MindTurn {
  key: string;
  phase: 'game_start' | 'turn' | 'reflection';
  handNo: number;
  street: Street | null;
  items: MindItem[];
  /** Long-term notes behind this turn's move: `read` = re-read during the turn (observed), `cited` = the player said it used it. */
  influences: NoteInfluence[];
  elapsedMs: number | null;
  calls: number;
  fallback: string | null;
}

/** Groups one player's events into turns: what it was shown, how it reasoned, what it did. */
export function buildMind(events: StoredEvent[], participantId: string): { turns: MindTurn[]; questions: Extract<MindItem, { kind: 'question' }>[] } {
  const turns: MindTurn[] = [];
  const questions: Extract<MindItem, { kind: 'question' }>[] = [];
  let handNo = 0;
  let street: Street = 'preflop';
  let current: MindTurn | null = null;
  const push = (i: MindItem) => {
    if (!current) {
      current = { key: `pre-${i.seq}`, phase: 'turn', handNo, street, items: [], influences: [], elapsedMs: null, calls: 0, fallback: null };
      turns.push(current);
    }
    current.items.push(i);
  };
  for (const { event: e, seq, ts } of events) {
    if (e.type === 'hand_start') {
      handNo = e.handNo;
      street = 'preflop';
      continue;
    }
    if (e.type === 'street') {
      street = e.street;
      continue;
    }
    if (!('participantId' in e) || e.participantId !== participantId) continue;
    switch (e.type) {
      case 'observation':
        current = { key: `t-${seq}`, phase: e.phase, handNo, street: e.phase === 'turn' ? street : null, items: [], influences: [], elapsedMs: null, calls: 0, fallback: null };
        turns.push(current);
        current.items.push({ kind: 'saw', seq, ts, content: e.content });
        break;
      case 'turn_start':
        // House players have no observation: open their turn here.
        current = { key: `t-${seq}`, phase: 'turn', handNo, street, items: [], influences: [], elapsedMs: null, calls: 0, fallback: null };
        turns.push(current);
        break;
      case 'thought':
        push({ kind: 'thought', seq, ts, text: e.text.replace(/\*\*/g, '').trim(), source: e.source });
        break;
      case 'inference':
        push({ kind: 'call', seq, ts, callNo: e.callNo, latencyMs: e.latencyMs, inputTokens: e.inputTokens, outputTokens: e.outputTokens, error: e.error, tools: e.toolCalls.map((c) => c.name) });
        break;
      case 'tool_result':
        if (e.tool !== 'play' || !e.ok) push({ kind: 'tool', seq, ts, tool: e.tool, args: e.args, result: e.result, ok: e.ok });
        break;
      case 'action':
        push({ kind: 'acted', seq, ts, label: actionLabel(e), fallback: e.fallback });
        break;
      case 'memory_influence': {
        if (!current) break;
        const list = current.influences;
        const add = (n: { id: string; header: string }, how: 'read' | 'cited') => {
          const found = list.find((x) => x.id === n.id);
          if (found) found[how] = true;
          else list.push({ id: n.id, header: n.header, read: how === 'read', cited: how === 'cited' });
        };
        e.read.forEach((n) => add(n, 'read'));
        e.cited.forEach((n) => add(n, 'cited'));
        break;
      }
      case 'memory_op':
        push({ kind: 'memory', seq, ts, op: e.op, memoryId: e.memoryId, header: e.header, ok: e.ok });
        break;
      case 'agent_failure':
        push({ kind: 'problem', seq, ts, detail: e.detail, failure: e.kind });
        break;
      case 'invalid_action':
        push({ kind: 'problem', seq, ts, detail: e.reason, failure: 'invalid action' });
        break;
      case 'turn_end':
        if (current) {
          current.elapsedMs = e.elapsedMs;
          current.calls = e.calls;
          current.fallback = e.fallback;
        }
        break;
      case 'reflection_end':
        if (current) current.calls = e.calls;
        break;
      case 'spectator_question':
        questions.push({ kind: 'question', seq, ts, question: e.question, answer: e.answer, error: e.error, latencyMs: e.latencyMs });
        break;
      default:
        break;
    }
  }
  // Turns of a house player with nothing in them (e.g. a game-start marker) are noise.
  return { turns: turns.filter((t) => t.items.length > 0), questions };
}

/** The most recent reasoning line per player, for speech bubbles on the table. */
export function latestThoughts(events: StoredEvent[], handNo: number): Map<string, string> {
  const out = new Map<string, string>();
  let h = 0;
  for (const { event: e } of events) {
    if (e.type === 'hand_start') {
      h = e.handNo;
      if (h === handNo) out.clear();
    }
    if (e.type === 'thought' && h === handNo && (e.source !== 'text' || !out.has(e.participantId))) out.set(e.participantId, e.text.replace(/\*\*/g, '').trim());
  }
  return out;
}
