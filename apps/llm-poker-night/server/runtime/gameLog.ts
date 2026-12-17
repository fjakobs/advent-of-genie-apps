import type { GameEvent, StoredEvent, Visibility } from '../../shared/types/poker';
import type { Store } from '../store/store';

type Listener = (e: StoredEvent) => void;

/**
 * Ordered, append-only event log of one game. Holds every event in memory while the game is live
 * (for spectators and agent observation cursors) and flushes to Lakebase in small batches.
 */
export class GameLog {
  readonly events: StoredEvent[] = [];
  private pending: StoredEvent[] = [];
  private listeners = new Set<Listener>();
  private timer: ReturnType<typeof setInterval>;
  private flushing: Promise<void> = Promise.resolve();
  closed = false;

  constructor(
    readonly gameId: string,
    readonly evaluationId: string,
    private readonly store: Store,
  ) {
    this.timer = setInterval(() => void this.flush(), 400);
  }

  append(visibility: Visibility, event: GameEvent): StoredEvent {
    const e: StoredEvent = { gameId: this.gameId, seq: this.events.length, ts: Date.now(), visibility, event };
    this.events.push(e);
    this.pending.push(e);
    for (const l of this.listeners) {
      try {
        l(e);
      } catch {
        // a broken spectator connection must never affect the game
      }
    }
    // After the game, late entries (spectator questions) are saved right away.
    if (this.closed) void this.flush();
    return e;
  }

  get lastSeq(): number {
    return this.events.length - 1;
  }

  /** Events with seq > after that this participant may see. Never includes spectator-only events. */
  visibleTo(participantId: string, after: number): StoredEvent[] {
    const out: StoredEvent[] = [];
    for (let i = after + 1; i < this.events.length; i++) {
      const e = this.events[i];
      if (!e) continue;
      const v = e.visibility;
      if (v.kind === 'public' || (v.kind === 'private' && v.to === participantId)) out.push(e);
    }
    return out;
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  flush(): Promise<void> {
    this.flushing = this.flushing.then(async () => {
      if (!this.pending.length) return;
      const batch = this.pending;
      this.pending = [];
      try {
        await this.store.insertEvents(batch);
      } catch (err) {
        console.error('[poker] event flush failed, retrying', err instanceof Error ? err.message : err);
        this.pending = batch.concat(this.pending);
      }
    });
    return this.flushing;
  }

  async close() {
    clearInterval(this.timer);
    await this.flush();
    if (this.pending.length) await this.flush();
    this.closed = true;
  }
}

/** Live games by id, for streaming to spectators while they run. */
export const liveGames = new Map<string, GameLog>();
