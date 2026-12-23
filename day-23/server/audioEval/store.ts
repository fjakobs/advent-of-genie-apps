/**
 * Private temporary storage for audio evaluation. Renders, reviews, patches and comparisons are
 * bound to the signed-in user; handles are opaque, records immutable. Audio lives in an
 * app-private temp directory (mode 0700) and expires with its record (records are per process).
 * Nothing here is logged.
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const TTL_MS = 12 * 60 * 60_000;
export const MAX_PER_OWNER = 80;

export interface Rec<T> {
  id: string;
  owner: string;
  at: number;
  data: T;
}

const ownerKey = (owner: string) => createHash('sha256').update(owner).digest('hex').slice(0, 24);

export class Bucket<T> {
  private recs = new Map<string, Rec<T>>();
  constructor(
    readonly prefix: string,
    private dir: string | null
  ) {}

  private file(owner: string, id: string) {
    if (!this.dir) return null;
    const d = join(this.dir, ownerKey(owner));
    mkdirSync(d, { recursive: true, mode: 0o700 });
    return join(d, `${id}.wav`);
  }

  validId(id: string) {
    return new RegExp(`^${this.prefix}_[0-9a-f]{32}$`).test(id);
  }

  put(owner: string, data: T, audio?: Uint8Array): Rec<T> {
    this.sweep();
    const mine = [...this.recs.values()].filter((r) => r.owner === owner).sort((a, b) => a.at - b.at);
    if (mine.length >= MAX_PER_OWNER && mine[0]) this.drop(mine[0]);
    const id = `${this.prefix}_${randomUUID().replace(/-/g, '')}`;
    const rec: Rec<T> = { id, owner, at: Date.now(), data };
    const f = audio ? this.file(owner, id) : null;
    if (f && audio) writeFileSync(f, audio, { mode: 0o600 });
    this.recs.set(id, rec);
    return rec;
  }

  /** Returns the record only for its owner (another user's handle looks like "not found"). */
  get(owner: string, id: string): Rec<T> | null {
    if (!this.validId(id)) return null;
    const rec = this.recs.get(id);
    if (!rec || rec.owner !== owner) return null;
    if (Date.now() - rec.at > TTL_MS) {
      this.drop(rec);
      return null;
    }
    return rec;
  }

  audio(owner: string, id: string): Uint8Array | null {
    const rec = this.get(owner, id);
    const f = rec ? this.file(owner, id) : null;
    if (!f) return null;
    try {
      return new Uint8Array(readFileSync(f));
    } catch {
      return null;
    }
  }

  list(owner: string): Rec<T>[] {
    return [...this.recs.values()].filter((r) => r.owner === owner && Date.now() - r.at <= TTL_MS);
  }

  private drop(rec: Rec<T>) {
    this.recs.delete(rec.id);
    const f = this.file(rec.owner, rec.id);
    if (f) rmSync(f, { force: true });
  }

  sweep() {
    const now = Date.now();
    for (const r of [...this.recs.values()]) if (now - r.at > TTL_MS) this.drop(r);
  }
}

export class EvalStore<R, V, P, C> {
  readonly dir: string;
  readonly renders: Bucket<R>;
  readonly reviews: Bucket<V>;
  readonly patches: Bucket<P>;
  readonly compares: Bucket<C>;

  constructor(dir = join(tmpdir(), 'caroloke-audio-eval')) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    // Audio from an earlier process has no record any more: remove it.
    this.cleanFiles(0);
    this.renders = new Bucket<R>('r', dir);
    this.reviews = new Bucket<V>('v', null);
    this.patches = new Bucket<P>('p', null);
    this.compares = new Bucket<C>('c', null);
  }

  private cleanFiles(maxAgeMs: number) {
    const now = Date.now();
    try {
      for (const d of readdirSync(this.dir)) {
        const full = join(this.dir, d);
        if (!statSync(full).isDirectory()) continue;
        for (const f of readdirSync(full)) {
          const fp = join(full, f);
          if (now - statSync(fp).mtimeMs >= maxAgeMs) rmSync(fp, { force: true });
        }
      }
    } catch {
      /* directory races are harmless */
    }
  }

  sweep() {
    for (const b of [this.renders, this.reviews, this.patches, this.compares]) b.sweep();
    this.cleanFiles(TTL_MS);
  }
}
