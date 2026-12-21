/**
 * Named Compose arrangements per user and song (app-owned Lakebase, owner-scoped like songs).
 * A row never changes the song itself: it stores the verified config (score revision, prompt,
 * resolved plan, instruments, tempo map, meter, transposition, mixer, seed, engine, model and
 * prompt versions) plus the resolved note events, so reopening needs no AI call.
 */
import { randomUUID } from 'node:crypto';
import type { Query } from './songs';

export interface ArrangementRow {
  id: string;
  songId: string;
  name: string;
  scoreRevision: number;
  config: unknown;
  events: unknown;
  createdAt: string;
  updatedAt: string;
}

const DDL = [
  `CREATE TABLE IF NOT EXISTS caroloke.arrangements (
     id UUID PRIMARY KEY,
     owner TEXT NOT NULL,
     song_id UUID NOT NULL REFERENCES caroloke.songs(id) ON DELETE CASCADE,
     name TEXT NOT NULL,
     score_revision INT NOT NULL,
     config JSONB NOT NULL,
     events JSONB NOT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS arrangements_owner_song_idx ON caroloke.arrangements (owner, song_id, updated_at DESC)`,
];

const row = (r: Record<string, unknown>, withData: boolean): ArrangementRow => ({
  id: String(r.id),
  songId: String(r.song_id),
  name: String(r.name),
  scoreRevision: Number(r.score_revision),
  config: withData ? r.config : null,
  events: withData ? r.events : null,
  createdAt: new Date(String(r.created_at)).toISOString(),
  updatedAt: new Date(String(r.updated_at)).toISOString(),
});

export class ArrangementStore {
  private ready: Promise<void> | null = null;
  constructor(
    private readonly q: Query,
    private readonly songsReady: () => Promise<void>
  ) {}

  init(): Promise<void> {
    this.ready ??= (async () => {
      await this.songsReady();
      for (const s of DDL) await this.q(s);
    })();
    return this.ready;
  }

  /** The song's current revision, or null when it isn't this owner's. */
  async songRevision(owner: string, songId: string): Promise<number | null> {
    await this.init();
    const r = await this.q(`SELECT revision FROM caroloke.songs WHERE id = $1 AND owner = $2`, [songId, owner]);
    const v = r.rows[0]?.revision;
    return v === undefined ? null : Number(v);
  }

  async list(owner: string, songId: string): Promise<ArrangementRow[]> {
    await this.init();
    const r = await this.q(
      `SELECT id, song_id, name, score_revision, config, events, created_at, updated_at FROM caroloke.arrangements WHERE owner = $1 AND song_id = $2 ORDER BY created_at ASC LIMIT 60`,
      [owner, songId]
    );
    return r.rows.map((x) => row(x, true));
  }

  async create(owner: string, songId: string, input: { name: string; scoreRevision: number; config: unknown; events: unknown }): Promise<ArrangementRow | null> {
    const rev = await this.songRevision(owner, songId);
    if (rev === null || input.scoreRevision > rev || input.scoreRevision < 1) return null;
    const id = randomUUID();
    const r = await this.q(
      `INSERT INTO caroloke.arrangements (id, owner, song_id, name, score_revision, config, events) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, song_id, name, score_revision, config, events, created_at, updated_at`,
      [id, owner, songId, input.name, input.scoreRevision, JSON.stringify(input.config), JSON.stringify(input.events)]
    );
    const x = r.rows[0];
    return x ? row(x, true) : null;
  }

  async rename(owner: string, id: string, name: string): Promise<boolean> {
    await this.init();
    const r = await this.q(`UPDATE caroloke.arrangements SET name = $3, updated_at = now() WHERE id = $1 AND owner = $2 RETURNING id`, [id, owner, name]);
    return r.rows.length > 0;
  }

  async duplicate(owner: string, id: string, name: string): Promise<ArrangementRow | null> {
    await this.init();
    const r = await this.q(
      `INSERT INTO caroloke.arrangements (id, owner, song_id, name, score_revision, config, events)
       SELECT $3, owner, song_id, $4, score_revision, config, events FROM caroloke.arrangements WHERE id = $1 AND owner = $2
       RETURNING id, song_id, name, score_revision, config, events, created_at, updated_at`,
      [id, owner, randomUUID(), name]
    );
    const x = r.rows[0];
    return x ? row(x, true) : null;
  }

  async remove(owner: string, id: string): Promise<boolean> {
    await this.init();
    const r = await this.q(`DELETE FROM caroloke.arrangements WHERE id = $1 AND owner = $2 RETURNING id`, [id, owner]);
    return r.rows.length > 0;
  }

  /** An older score revision (to replay an arrangement saved before a correction). */
  async revision(owner: string, songId: string, revision: number): Promise<{ musicxml: string; corrections: unknown } | null> {
    await this.init();
    const r = await this.q(`SELECT musicxml, corrections FROM caroloke.revisions WHERE song_id = $1 AND revision = $2 AND owner = $3`, [songId, revision, owner]);
    const x = r.rows[0];
    return x ? { musicxml: String(x.musicxml), corrections: x.corrections } : null;
  }
}
