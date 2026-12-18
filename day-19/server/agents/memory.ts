import { MEMORY_LIMITS, type Memory } from '../../shared/types/poker';
import type { Store } from '../store/store';

export type MemoryResult = { ok: true; message: string; memory?: Memory } | { ok: false; message: string };

/**
 * Per-participant memory stores for one evaluation. Each participant only ever reaches its own store;
 * the participant id comes from the harness, never from model output.
 */
export class MemoryBank {
  private byParticipant = new Map<string, Map<string, Memory>>();
  private counter = 0;

  constructor(
    readonly evaluationId: string,
    private readonly store: Store,
  ) {}

  async load() {
    const all = await this.store.loadMemories(this.evaluationId);
    for (const m of all) {
      this.storeFor(m.participantId).set(m.id, m);
      this.bump(m.id);
    }
  }

  private bump(id: string) {
    const n = Number.parseInt(id.replace(/^m/, ''), 10);
    if (Number.isFinite(n) && n > this.counter) this.counter = n;
  }

  /** Copies final memories from a previous evaluation for participants with the same id and model. */
  async seedFrom(sourceEvaluationId: string, mapping: Map<string, string>) {
    const source = await this.store.loadMemories(sourceEvaluationId);
    for (const m of source) {
      const target = mapping.get(m.participantId);
      if (!target) continue;
      const copy: Memory = { ...m, participantId: target, readCount: 0, gameNo: 0 };
      this.storeFor(target).set(copy.id, copy);
      await this.store.upsertMemory(this.evaluationId, copy);
      await this.store.logMemoryEvent({
        evaluationId: this.evaluationId,
        participantId: target,
        memoryId: copy.id,
        op: 'seed',
        header: copy.header,
        body: copy.body,
        gameNo: 0,
      });
      this.bump(copy.id);
    }
  }

  private storeFor(participantId: string): Map<string, Memory> {
    let s = this.byParticipant.get(participantId);
    if (!s) {
      s = new Map();
      this.byParticipant.set(participantId, s);
    }
    return s;
  }

  list(participantId: string): Memory[] {
    return [...this.storeFor(participantId).values()];
  }

  headers(participantId: string): { id: string; header: string }[] {
    return this.list(participantId).map((m) => ({ id: m.id, header: m.header }));
  }

  async read(participantId: string, id: string, gameNo: number): Promise<MemoryResult> {
    const m = this.storeFor(participantId).get(id);
    if (!m) return { ok: false, message: `No memory with id "${id}". Your memory ids: ${this.list(participantId).map((x) => x.id).join(', ') || 'none'}.` };
    m.readCount += 1;
    await this.store.upsertMemory(this.evaluationId, m);
    await this.store.logMemoryEvent({ evaluationId: this.evaluationId, participantId, memoryId: id, op: 'read', header: m.header, body: null, gameNo });
    return { ok: true, message: JSON.stringify({ id: m.id, header: m.header, body: m.body }), memory: m };
  }

  async save(participantId: string, input: { id?: string; header: string; body: string }, gameNo: number): Promise<MemoryResult> {
    const header = input.header.trim();
    const body = input.body.trim();
    if (!header) return { ok: false, message: 'header must not be empty.' };
    if (header.length > MEMORY_LIMITS.headerChars) return { ok: false, message: `header is ${header.length} characters; the limit is ${MEMORY_LIMITS.headerChars}.` };
    if (body.length > MEMORY_LIMITS.bodyChars) return { ok: false, message: `body is ${body.length} characters; the limit is ${MEMORY_LIMITS.bodyChars}.` };
    const s = this.storeFor(participantId);
    const now = new Date().toISOString();
    if (input.id) {
      const existing = s.get(input.id);
      if (!existing) return { ok: false, message: `No memory with id "${input.id}" to update. Omit id to create a new memory.` };
      existing.header = header;
      existing.body = body;
      existing.updatedAt = now;
      existing.gameNo = gameNo;
      await this.store.upsertMemory(this.evaluationId, existing);
      await this.store.logMemoryEvent({ evaluationId: this.evaluationId, participantId, memoryId: existing.id, op: 'update', header, body, gameNo });
      return { ok: true, message: `Updated memory ${existing.id}.`, memory: existing };
    }
    if (s.size >= MEMORY_LIMITS.maxMemories) {
      return { ok: false, message: `You already have ${MEMORY_LIMITS.maxMemories} memories, the maximum. Update or delete one first.` };
    }
    this.counter += 1;
    const id = `m${this.counter}`;
    const m: Memory = { id, participantId, header, body, createdAt: now, updatedAt: now, gameNo, readCount: 0 };
    s.set(id, m);
    await this.store.upsertMemory(this.evaluationId, m);
    await this.store.logMemoryEvent({ evaluationId: this.evaluationId, participantId, memoryId: id, op: 'create', header, body, gameNo });
    return { ok: true, message: `Saved new memory ${id}.`, memory: m };
  }

  async remove(participantId: string, id: string, gameNo: number): Promise<MemoryResult> {
    const s = this.storeFor(participantId);
    const m = s.get(id);
    if (!m) return { ok: false, message: `No memory with id "${id}".` };
    s.delete(id);
    await this.store.deleteMemory(this.evaluationId, participantId, id);
    await this.store.logMemoryEvent({ evaluationId: this.evaluationId, participantId, memoryId: id, op: 'delete', header: m.header, body: null, gameNo });
    return { ok: true, message: `Deleted memory ${id}.` };
  }
}
