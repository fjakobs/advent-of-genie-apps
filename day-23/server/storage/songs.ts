/**
 * Per-user persistent storage (Lakebase Postgres, app-owned). Every query is scoped by the
 * owner id taken from the authenticated request; there is no shared/demo table here, so user
 * uploads never enter the demo catalog.
 *
 * Score revision interface: each accepted import or correction appends an immutable revision
 * (MusicXML + corrections + selected part + band choice). The song points at its latest.
 */
import { randomUUID } from 'node:crypto';

export type Query = (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;

export interface SongSummary {
  id: string;
  title: string;
  kind: 'scan' | 'import';
  revision: number;
  needsReview: number;
  updatedAt: string;
}

export interface Revision {
  songId: string;
  revision: number;
  musicxml: string;
  corrections: unknown[];
  passages: unknown[];
  selectedGuide: string | null;
  band: unknown;
  tempo: unknown;
  meta: unknown;
  createdAt: string;
}

const DDL = [
  `CREATE SCHEMA IF NOT EXISTS caroloke`,
  `CREATE TABLE IF NOT EXISTS caroloke.songs (
     id UUID PRIMARY KEY,
     owner TEXT NOT NULL,
     title TEXT NOT NULL,
     kind TEXT NOT NULL,
     revision INT NOT NULL DEFAULT 1,
     needs_review INT NOT NULL DEFAULT 0,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS songs_owner_idx ON caroloke.songs (owner, updated_at DESC)`,
  `CREATE TABLE IF NOT EXISTS caroloke.revisions (
     song_id UUID NOT NULL REFERENCES caroloke.songs(id) ON DELETE CASCADE,
     revision INT NOT NULL,
     owner TEXT NOT NULL,
     musicxml TEXT NOT NULL,
     corrections JSONB NOT NULL DEFAULT '[]',
     passages JSONB NOT NULL DEFAULT '[]',
     selected_guide TEXT,
     band JSONB,
     tempo JSONB,
     meta JSONB,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (song_id, revision)
   )`,
  `CREATE TABLE IF NOT EXISTS caroloke.sources (
     song_id UUID NOT NULL REFERENCES caroloke.songs(id) ON DELETE CASCADE,
     page INT NOT NULL,
     owner TEXT NOT NULL,
     mime TEXT NOT NULL,
     bytes BYTEA NOT NULL,
     crop JSONB,
     rotation INT NOT NULL DEFAULT 0,
     PRIMARY KEY (song_id, page)
   )`,
];

export class SongStore {
  private ready: Promise<void> | null = null;
  constructor(private readonly q: Query) {}

  init(): Promise<void> {
    this.ready ??= (async () => {
      for (const s of DDL) await this.q(s);
    })();
    return this.ready;
  }

  async list(owner: string): Promise<SongSummary[]> {
    await this.init();
    const r = await this.q(`SELECT id, title, kind, revision, needs_review, updated_at FROM caroloke.songs WHERE owner = $1 ORDER BY updated_at DESC LIMIT 50`, [owner]);
    return r.rows.map((row) => ({
      id: String(row.id),
      title: String(row.title),
      kind: row.kind === 'import' ? 'import' : 'scan',
      revision: Number(row.revision),
      needsReview: Number(row.needs_review),
      updatedAt: new Date(String(row.updated_at)).toISOString(),
    }));
  }

  async create(
    owner: string,
    input: { title: string; kind: 'scan' | 'import'; revision: Omit<Revision, 'songId' | 'revision' | 'createdAt'>; needsReview: number; sources: { mime: string; bytes: Buffer; crop: unknown; rotation: number }[] }
  ): Promise<string> {
    await this.init();
    const id = randomUUID();
    await this.q(`INSERT INTO caroloke.songs (id, owner, title, kind, revision, needs_review) VALUES ($1, $2, $3, $4, 1, $5)`, [id, owner, input.title, input.kind, input.needsReview]);
    await this.insertRevision(owner, id, 1, input.revision);
    for (const [page, s] of input.sources.entries()) {
      await this.q(`INSERT INTO caroloke.sources (song_id, page, owner, mime, bytes, crop, rotation) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [id, page, owner, s.mime, s.bytes, JSON.stringify(s.crop), s.rotation]);
    }
    return id;
  }

  private async insertRevision(owner: string, songId: string, revision: number, r: Omit<Revision, 'songId' | 'revision' | 'createdAt'>) {
    await this.q(
      `INSERT INTO caroloke.revisions (song_id, revision, owner, musicxml, corrections, passages, selected_guide, band, tempo, meta) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [songId, revision, owner, r.musicxml, JSON.stringify(r.corrections), JSON.stringify(r.passages), r.selectedGuide, JSON.stringify(r.band ?? null), JSON.stringify(r.tempo ?? null), JSON.stringify(r.meta ?? null)]
    );
  }

  /** Latest revision for this owner, or null (not found and not yours look the same). */
  async open(owner: string, songId: string): Promise<(Revision & { title: string; kind: string }) | null> {
    await this.init();
    const r = await this.q(
      `SELECT s.title, s.kind, r.* FROM caroloke.songs s JOIN caroloke.revisions r ON r.song_id = s.id AND r.revision = s.revision WHERE s.id = $1 AND s.owner = $2 AND r.owner = $2`,
      [songId, owner]
    );
    const row = r.rows[0];
    if (!row) return null;
    return {
      songId,
      title: String(row.title),
      kind: String(row.kind),
      revision: Number(row.revision),
      musicxml: String(row.musicxml),
      corrections: arr(row.corrections),
      passages: arr(row.passages),
      selectedGuide: typeof row.selected_guide === 'string' ? row.selected_guide : null,
      band: row.band ?? null,
      tempo: row.tempo ?? null,
      meta: row.meta ?? null,
      createdAt: new Date(String(row.created_at)).toISOString(),
    };
  }

  /** Append a revision (accepted fixes, part or band choice). Returns the new revision number. */
  async revise(owner: string, songId: string, patch: Partial<Omit<Revision, 'songId' | 'revision' | 'createdAt'>> & { needsReview?: number }): Promise<number | null> {
    const cur = await this.open(owner, songId);
    if (!cur) return null;
    const next = cur.revision + 1;
    await this.insertRevision(owner, songId, next, {
      musicxml: patch.musicxml ?? cur.musicxml,
      corrections: patch.corrections ?? cur.corrections,
      passages: patch.passages ?? cur.passages,
      selectedGuide: patch.selectedGuide !== undefined ? patch.selectedGuide : cur.selectedGuide,
      band: patch.band !== undefined ? patch.band : cur.band,
      tempo: patch.tempo !== undefined ? patch.tempo : cur.tempo,
      meta: cur.meta,
    });
    await this.q(`UPDATE caroloke.songs SET revision = $1, needs_review = COALESCE($2, needs_review), updated_at = now() WHERE id = $3 AND owner = $4`, [next, patch.needsReview ?? null, songId, owner]);
    return next;
  }

  async rename(owner: string, songId: string, title: string): Promise<boolean> {
    await this.init();
    const r = await this.q(`UPDATE caroloke.songs SET title = $1, updated_at = now() WHERE id = $2 AND owner = $3 RETURNING id`, [title, songId, owner]);
    return r.rows.length > 0;
  }

  async remove(owner: string, songId: string): Promise<boolean> {
    await this.init();
    const r = await this.q(`DELETE FROM caroloke.songs WHERE id = $1 AND owner = $2 RETURNING id`, [songId, owner]);
    return r.rows.length > 0;
  }

  async source(owner: string, songId: string, page: number): Promise<{ mime: string; bytes: Buffer } | null> {
    await this.init();
    const r = await this.q(`SELECT mime, bytes FROM caroloke.sources WHERE song_id = $1 AND page = $2 AND owner = $3`, [songId, page, owner]);
    const row = r.rows[0];
    if (!row || !Buffer.isBuffer(row.bytes)) return null;
    return { mime: String(row.mime), bytes: row.bytes };
  }
}

const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
