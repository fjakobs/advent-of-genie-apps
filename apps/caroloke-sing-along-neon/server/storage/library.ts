/**
 * Everything else a user creates, kept in the same app-owned Lakebase as songs and scoped by
 * owner: uploaded photos (as sent), scans (status, the prepared pages and the reading result),
 * and the Compose chat for each saved song. The in-memory scan jobs stay the fast path; these
 * rows are what survives a restart or the 45-minute job expiry.
 */
import { randomUUID } from 'node:crypto';
import type { Query } from './songs';

const DDL = [
  `CREATE TABLE IF NOT EXISTS caroloke.uploads (
     id UUID PRIMARY KEY,
     owner TEXT NOT NULL,
     bytes BYTEA NOT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS uploads_owner_idx ON caroloke.uploads (owner, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS caroloke.scans (
     id UUID PRIMARY KEY,
     owner TEXT NOT NULL,
     title TEXT,
     status TEXT NOT NULL,
     upload_ids JSONB NOT NULL DEFAULT '[]',
     result JSONB,
     error JSONB,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS scans_owner_idx ON caroloke.scans (owner, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS caroloke.scan_pages (
     scan_id UUID NOT NULL REFERENCES caroloke.scans(id) ON DELETE CASCADE,
     page INT NOT NULL,
     owner TEXT NOT NULL,
     mime TEXT NOT NULL,
     bytes BYTEA NOT NULL,
     crop JSONB,
     rotation INT NOT NULL DEFAULT 0,
     PRIMARY KEY (scan_id, page)
   )`,
  `CREATE TABLE IF NOT EXISTS caroloke.chat_messages (
     id UUID PRIMARY KEY,
     owner TEXT NOT NULL,
     song_id UUID NOT NULL REFERENCES caroloke.songs(id) ON DELETE CASCADE,
     role TEXT NOT NULL,
     text TEXT NOT NULL,
     options JSONB,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS chat_owner_song_idx ON caroloke.chat_messages (owner, song_id, created_at)`,
];

export interface ScanPage {
  mime: string;
  bytes: Buffer;
  crop: unknown;
  rotation: number;
}

export interface SavedScan {
  id: string;
  title: string | null;
  status: string;
  result: unknown;
  error: unknown;
  createdAt: string;
}

export interface ChatRow {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  options: string[] | null;
  createdAt: string;
}

const iso = (v: unknown) => new Date(String(v)).toISOString();

export class LibraryStore {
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

  // ── Uploaded photos ──
  async saveUpload(owner: string, id: string, bytes: Buffer): Promise<void> {
    await this.init();
    await this.q(`INSERT INTO caroloke.uploads (id, owner, bytes) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`, [id, owner, bytes]);
  }

  async upload(owner: string, id: string): Promise<Buffer | null> {
    await this.init();
    const r = await this.q(`SELECT bytes FROM caroloke.uploads WHERE id = $1 AND owner = $2`, [id, owner]);
    const b = r.rows[0]?.bytes;
    return Buffer.isBuffer(b) ? b : null;
  }

  // ── Scans ──
  async startScan(owner: string, id: string, input: { title: string | null; uploadIds: string[]; pages: ScanPage[] }): Promise<void> {
    await this.init();
    await this.q(`INSERT INTO caroloke.scans (id, owner, title, status, upload_ids) VALUES ($1, $2, $3, 'running', $4)`, [id, owner, input.title, JSON.stringify(input.uploadIds)]);
    for (const [page, p] of input.pages.entries()) {
      await this.q(`INSERT INTO caroloke.scan_pages (scan_id, page, owner, mime, bytes, crop, rotation) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [
        id,
        page,
        owner,
        p.mime,
        p.bytes,
        JSON.stringify(p.crop ?? null),
        p.rotation,
      ]);
    }
  }

  async finishScan(owner: string, id: string, status: 'done' | 'failed' | 'cancelled', result: unknown, error: unknown): Promise<void> {
    await this.init();
    await this.q(`UPDATE caroloke.scans SET status = $3, result = $4, error = $5, updated_at = now() WHERE id = $1 AND owner = $2`, [
      id,
      owner,
      status,
      JSON.stringify(result ?? null),
      JSON.stringify(error ?? null),
    ]);
  }

  /** Keeps the stored result in step with review choices made on the live job. */
  async updateScanResult(owner: string, id: string, result: unknown): Promise<void> {
    await this.init();
    await this.q(`UPDATE caroloke.scans SET result = $3, updated_at = now() WHERE id = $1 AND owner = $2`, [id, owner, JSON.stringify(result ?? null)]);
  }

  async scan(owner: string, id: string): Promise<SavedScan | null> {
    await this.init();
    const r = await this.q(`SELECT id, title, status, result, error, created_at FROM caroloke.scans WHERE id = $1 AND owner = $2`, [id, owner]);
    const x = r.rows[0];
    if (!x) return null;
    // A scan still "running" in the table lost its live job (restart): report it as failed.
    const lost = x.status === 'running';
    return {
      id: String(x.id),
      title: typeof x.title === 'string' ? x.title : null,
      status: lost ? 'failed' : String(x.status),
      result: x.result ?? null,
      error: lost ? { code: 'error', message: 'This reading was interrupted. Scan the page again.' } : (x.error ?? null),
      createdAt: iso(x.created_at),
    };
  }

  async scanPages(owner: string, id: string): Promise<ScanPage[]> {
    await this.init();
    const r = await this.q(`SELECT mime, bytes, crop, rotation FROM caroloke.scan_pages WHERE scan_id = $1 AND owner = $2 ORDER BY page`, [id, owner]);
    return r.rows.flatMap((x) => (Buffer.isBuffer(x.bytes) ? [{ mime: String(x.mime), bytes: x.bytes, crop: x.crop ?? null, rotation: Number(x.rotation) || 0 }] : []));
  }

  // ── Compose chat per saved song ──
  async chat(owner: string, songId: string): Promise<ChatRow[]> {
    await this.init();
    const r = await this.q(
      `SELECT id, role, text, options, created_at FROM (
         SELECT id, role, text, options, created_at FROM caroloke.chat_messages WHERE owner = $1 AND song_id = $2 ORDER BY created_at DESC LIMIT 60
       ) t ORDER BY created_at ASC`,
      [owner, songId]
    );
    return r.rows.map((x) => ({
      id: String(x.id),
      role: x.role === 'assistant' ? 'assistant' : 'user',
      text: String(x.text),
      options: Array.isArray(x.options) ? x.options.filter((o): o is string => typeof o === 'string') : null,
      createdAt: iso(x.created_at),
    }));
  }

  /** Null when the song isn't this owner's. */
  async addChat(owner: string, songId: string, m: { role: 'user' | 'assistant'; text: string; options: string[] | null }): Promise<string | null> {
    await this.init();
    const id = randomUUID();
    const r = await this.q(
      `INSERT INTO caroloke.chat_messages (id, owner, song_id, role, text, options)
       SELECT $1, $2, s.id, $4, $5, $6 FROM caroloke.songs s WHERE s.id = $3 AND s.owner = $2
       RETURNING id`,
      [id, owner, songId, m.role, m.text, JSON.stringify(m.options)]
    );
    return r.rows.length ? id : null;
  }

  async clearChat(owner: string, songId: string): Promise<void> {
    await this.init();
    await this.q(`DELETE FROM caroloke.chat_messages WHERE owner = $1 AND song_id = $2`, [owner, songId]);
  }
}
