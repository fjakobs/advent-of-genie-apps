/**
 * Runs an evaluation in the background: one game (poker night) or repeated games until a deadline
 * (continuous). Survives spectators leaving; spectators only read the event log.
 */
import { randomUUID } from 'node:crypto';
import type { AskResult, EvaluationConfig, EvaluationStatus, Participant, Visibility } from '../../shared/types/poker';
import { noteHandover } from '../../shared/types/poker';
import { PokerGame } from '../poker/engine';
import { AgentSession } from '../agents/harness';
import { MemoryBank } from '../agents/memory';
import { baselineDecision } from '../agents/baseline';
import type { Store } from '../store/store';
import { GameLog, liveGames } from './gameLog';

const SPECTATOR: Visibility = { kind: 'spectator' };

/** Pause after each hand so the showdown and the pot moving to the winner can be watched. */
const HAND_RESULT_PAUSE_MS = 2800;

export class EvaluationRunner {
  status: EvaluationStatus = 'pending';
  private paused = false;
  private resumeWaiters: (() => void)[] = [];
  private stopRequested = false;
  currentGameId: string | null = null;
  deadline: number | null = null;
  readonly memory: MemoryBank;
  /** Live per-participant state for spectators. */
  agentStates = new Map<string, string>();
  /** Agent contexts of the current (or most recent) game, kept so spectators can keep asking questions. */
  private sessions = new Map<string, AgentSession>();

  async ask(participantId: string, question: string): Promise<AskResult> {
    const p = this.config.participants.find((x) => x.id === participantId);
    if (!p) return { participantId, question, answer: null, error: 'No such player in this evaluation.', latencyMs: 0 };
    if (p.kind === 'baseline') {
      return {
        participantId,
        question,
        answer: null,
        error: "The house player follows fixed rules and can't talk. Its rule for each action is shown in its thoughts.",
        latencyMs: 0,
      };
    }
    const s = this.sessions.get(participantId);
    if (!s) return { participantId, question, answer: null, error: 'This player has not sat down at a table yet.', latencyMs: 0 };
    return s.ask(question);
  }

  constructor(
    readonly id: string,
    readonly config: EvaluationConfig,
    private readonly store: Store,
  ) {
    this.memory = new MemoryBank(id, store);
  }

  pause() {
    if (this.status !== 'running') return;
    this.paused = true;
    this.status = 'paused';
    void this.store.updateEvaluation(this.id, { status: 'paused' });
  }

  resume() {
    if (this.status !== 'paused') return;
    this.paused = false;
    this.status = 'running';
    void this.store.updateEvaluation(this.id, { status: 'running' });
    const ws = this.resumeWaiters;
    this.resumeWaiters = [];
    ws.forEach((w) => w());
  }

  stop() {
    if (['completed', 'stopped', 'failed', 'interrupted'].includes(this.status)) return;
    this.stopRequested = true;
    this.status = 'stopping';
    void this.store.updateEvaluation(this.id, { status: 'stopping' });
    if (this.paused) {
      this.paused = false;
      const ws = this.resumeWaiters;
      this.resumeWaiters = [];
      ws.forEach((w) => w());
    }
  }

  private gate(): Promise<void> {
    if (!this.paused) return Promise.resolve();
    return new Promise((r) => this.resumeWaiters.push(r));
  }

  async run() {
    try {
      await this.memory.load();
      if (this.config.memorySnapshotFrom) {
        const src = await this.store.getEvaluation(this.config.memorySnapshotFrom);
        if (src) {
          const mapping = noteHandover(this.config.participants, src.config.participants);
          await this.memory.seedFrom(src.id, mapping);
        }
      }
      const now = Date.now();
      this.deadline = this.config.mode === 'continuous' ? now + this.config.durationMinutes * 60_000 : null;
      this.status = 'running';
      await this.store.updateEvaluation(this.id, {
        status: 'running',
        started_at: new Date(now),
        deadline: this.deadline ? new Date(this.deadline) : null,
      });
      let gameNo = 0;
      for (;;) {
        if (this.stopRequested) break;
        if (this.config.mode === 'poker-night' && gameNo >= 1) break;
        if (this.config.mode === 'continuous' && this.deadline !== null && Date.now() >= this.deadline) break;
        gameNo += 1;
        await this.runGame(gameNo);
      }
      const finalStatus: EvaluationStatus = this.stopRequested ? 'stopped' : 'completed';
      this.status = finalStatus;
      await this.store.updateEvaluation(this.id, { status: finalStatus, ended_at: new Date(), current_game_id: null });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[poker] evaluation failed', this.id, msg);
      this.status = 'failed';
      await this.store.updateEvaluation(this.id, { status: 'failed', ended_at: new Date(), error: msg.slice(0, 500) }).catch(() => undefined);
    } finally {
      this.currentGameId = null;
      this.agentStates.clear();
    }
  }

  private async runGame(gameNo: number) {
    const cfg = this.config;
    const n = cfg.participants.length;
    const shift = (gameNo - 1) % n;
    // Rotate seats each game so nobody keeps a positional advantage.
    const seated: Participant[] = cfg.participants.map((_, i) => cfg.participants[(i + shift) % n]).filter((p): p is Participant => !!p);
    const gameId = randomUUID();
    const seed = `${cfg.seed}:game:${gameNo}`;
    await this.store.createGame({ id: gameId, evaluationId: this.id, gameNo, seed, seats: seated.map((p) => p.id) });
    this.currentGameId = gameId;
    await this.store.updateEvaluation(this.id, { current_game_id: gameId });
    const log = new GameLog(gameId, this.id, this.store);
    liveGames.set(gameId, log);

    const game = new PokerGame(
      { gameNo, seats: seated.map((p) => ({ id: p.id, name: p.name })), startingStack: cfg.startingStack, smallBlind: cfg.smallBlind, bigBlind: cfg.bigBlind, handsPerGame: cfg.handsPerGame, seed },
      (v, e) => log.append(v, e),
    );
    const names = new Map(seated.map((p) => [p.id, p.name]));
    game.start();
    const sessions = new Map<string, AgentSession>();
    this.sessions = sessions;
    for (const p of seated) {
      if (p.kind === 'llm') {
        const s = new AgentSession(p, cfg, log, game, this.memory, names, gameNo);
        s.init();
        sessions.set(p.id, s);
      }
      this.agentStates.set(p.id, 'waiting');
    }

    let incompleteReason: string | null = null;
    let crashed = false;
    let actionsThisHand = 0;
    try {
      handLoop: while (game.startHand()) {
        actionsThisHand = 0;
        while (game.handInProgress) {
          await this.gate();
          if (this.stopRequested) {
            incompleteReason = 'Stopped by a spectator';
            game.abortHand();
            break handLoop;
          }
          if (this.deadline !== null && Date.now() > this.deadline + cfg.graceSeconds * 1000) {
            incompleteReason = 'Evaluation time ran out';
            game.abortHand();
            break handLoop;
          }
          const pid = game.toAct;
          if (!pid) break;
          if (++actionsThisHand > 400) throw new Error('Hand did not terminate');
          log.append(SPECTATOR, { type: 'turn_start', handNo: game.handNo, participantId: pid });
          this.agentStates.set(pid, 'active');
          const session = sessions.get(pid);
          if (session) {
            await session.takeTurn();
          } else {
            const me = game.player(pid);
            const legal = game.legalActions(pid);
            if (!me || !legal) throw new Error('No legal actions for player to act');
            const d = baselineDecision({ hole: me.hole, board: game.board, legal, pot: game.pot(), bigBlind: cfg.bigBlind, seed: `${seed}:${game.handNo}:${log.lastSeq}` });
            log.append(SPECTATOR, { type: 'thought', participantId: pid, handNo: game.handNo, street: game.street, text: d.reasoning, source: 'rule' });
            // Small pause so spectators can follow the house player.
            await new Promise((r) => setTimeout(r, 450));
            const started = Date.now();
            const res = game.act(pid, d.action, d.amount);
            if (!res.ok) game.act(pid, legal.actions.includes('check') ? 'check' : 'fold', undefined, 'baseline fallback');
            log.append(SPECTATOR, { type: 'turn_end', participantId: pid, elapsedMs: Date.now() - started, calls: 0, fallback: null });
          }
          const me = game.player(pid);
          this.agentStates.set(pid, me?.out ? 'finished' : 'waiting');
        }
        for (const p of game.players) if (p.out) this.agentStates.set(p.id, 'finished');
        void this.store.setHandsPlayed(gameId, game.handNo);
        // Let spectators see the result (winning cards, chips sliding to the winner) before the next deal.
        if (!this.stopRequested) await new Promise((r) => setTimeout(r, HAND_RESULT_PAUSE_MS));
      }
    } catch (err) {
      incompleteReason = `Engine error: ${err instanceof Error ? err.message : String(err)}`;
      crashed = true;
      game.abortHand();
    }

    const result = game.finishGame(incompleteReason);
    const status = incompleteReason ? 'incomplete' : 'completed';
    // After any game that dealt at least one hand (including one a spectator stopped or that ran out of time):
    // each player writes its summary for spectators, then, with memory on, updates its notes so a rematch
    // keeps what it learned. Skipped only when the engine itself failed.
    if (!crashed && game.handNo >= 1) {
      await Promise.all(
        [...sessions.values()].map(async (s) => {
          this.agentStates.set(s.participant.id, 'active');
          await s.summarize(result.stacks, incompleteReason);
          if (cfg.memoryEnabled) await s.reflect();
          this.agentStates.set(s.participant.id, 'finished');
        }),
      );
    }
    for (const p of seated) this.agentStates.set(p.id, 'finished');
    await this.store.finishGame(gameId, { status, handsPlayed: game.handNo, finalStacks: result.stacks, winnerIds: result.winnerIds, incompleteReason });
    await log.close();
    liveGames.delete(gameId);
  }
}

/** Active runners by evaluation id. */
export const runners = new Map<string, EvaluationRunner>();
