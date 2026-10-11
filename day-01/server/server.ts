import { createApp, server, lakebase } from '@databricks/appkit';
import { WorkspaceClient } from '@databricks/sdk-experimental';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { generateImage, buildSweaterPrompt, resolveScene } from './imageGeneration';

const isProd = process.env.NODE_ENV === 'production';

/** Retry a flaky async op (Lakebase cold-start, OAuth token warm-up, proxy hiccup). */
async function withRetry<T>(label: string, fn: () => Promise<T>, attempts = 5, delayMs = 1500): Promise<T> {
  let lastErr: unknown;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      console.warn(
        `[photobooth] ${label} attempt ${i}/${attempts} failed:`,
        err instanceof Error ? err.message : String(err)
      );
      if (i < attempts) await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastErr;
}

/*
 * In production the Lakebase pool authenticates as the app service principal
 * (OAuth-m2m, platform-injected creds) and owns its schema. In local preview the
 * platform injects the SP as PGUSER, but the SP has no usable login on a fresh
 * branch — only the editor (PAT) can connect. So in preview we pin the pool to
 * the editor's PAT client AND override the username with the editor identity.
 * Both environments run the same code; only the identity differs.
 */
async function resolveLakebaseConfig() {
  if (isProd) return {};
  const workspaceClient = new WorkspaceClient({ authType: 'pat' });
  const me = await withRetry('resolve editor identity', () => workspaceClient.currentUser.me());
  if (!me.userName) {
    throw new Error('Could not resolve the editor identity for the local Lakebase connection.');
  }
  return { pool: { workspaceClient, user: me.userName } };
}
const lakebaseConfig = await resolveLakebaseConfig();

/** Resolve the signed-in user from the Databricks Apps proxy headers. */
function currentUser(req: Request): string {
  const email = req.header('x-forwarded-email') || req.header('x-forwarded-user');
  if (email) return email.toLowerCase();
  if (isProd) throw new Error('Missing authenticated user');
  return 'dev@localhost';
}

const GenerateRequest = z.object({
  scene: z.string().min(1),
  image: z.string().startsWith('data:image/').max(20_000_000),
  tier: z.enum(['turbo', 'balanced', 'deluxe']).default('turbo'),
});

type PhotoRow = {
  id: string;
  owner_email: string;
  scene: string;
  scene_label: string;
  image_data: string;
  published: boolean;
  published_at: string | null;
  created_at: string;
};

// Once headers are flushed the status is always 200, so errors are sent in the body as { error }.
async function streamResult(res: Response, work: () => Promise<unknown>) {
  res.setHeader('Content-Type', 'application/x-ndjson');
  res.flushHeaders();
  const heartbeat = setInterval(() => res.write('\n'), 10_000);
  try {
    res.end(JSON.stringify(await work()) + '\n');
  } catch (err) {
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }) + '\n');
  } finally {
    clearInterval(heartbeat);
  }
}

await createApp({
  plugins: [server({ bodyLimit: '25mb' }), lakebase(lakebaseConfig)],
  async onPluginsReady(appkit) {
    // Bootstrap the schema. The owning identity creates it on first run; on later
    // runs (and for the deployed SP, which has DML grants but may not own the
    // objects) re-running the DDL can raise benign ownership errors — tolerate
    // those as long as the table is actually present and usable.
    try {
      await withRetry('schema bootstrap', () =>
        appkit.lakebase.query(`
        CREATE SCHEMA IF NOT EXISTS photobooth;
        CREATE TABLE IF NOT EXISTS photobooth.photos (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          owner_email TEXT NOT NULL,
          scene TEXT NOT NULL,
          scene_label TEXT NOT NULL,
          image_data TEXT NOT NULL,
          published BOOLEAN NOT NULL DEFAULT FALSE,
          published_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_photos_owner ON photobooth.photos (owner_email, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_photos_published ON photobooth.photos (published, published_at DESC);
      `)
      );
    } catch (err) {
      const check = await appkit.lakebase.query<{ t: string | null }>(`SELECT to_regclass('photobooth.photos') AS t`);
      if (!check.rows[0]?.t) throw err;
      console.warn(
        '[photobooth] schema bootstrap skipped (objects already exist):',
        err instanceof Error ? err.message : String(err)
      );
    }

    appkit.server.extend((app) => {
      // Who is signed in
      app.get('/api/whoami', (req, res) => {
        try {
          res.json({ email: currentUser(req) });
        } catch {
          res.status(401).json({ error: 'Not authenticated' });
        }
      });

      // Generate a festive sweater portrait, auto-save it, and return the record.
      app.post('/api/photos/generate', (req, res) => {
        const parsed = GenerateRequest.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.message });
          return;
        }
        let user: string;
        try {
          user = currentUser(req);
        } catch {
          res.status(401).json({ error: 'Not authenticated' });
          return;
        }
        const { scene, image, tier } = parsed.data;
        void streamResult(res, async () => {
          const resolved = resolveScene(scene);
          const dataUrl = await generateImage(buildSweaterPrompt(resolved.description), image, tier);
          const { rows } = await appkit.lakebase.query<
            Pick<PhotoRow, 'id' | 'scene' | 'scene_label' | 'published' | 'created_at'>
          >(
            `INSERT INTO photobooth.photos (owner_email, scene, scene_label, image_data)
             VALUES ($1, $2, $3, $4)
             RETURNING id, scene, scene_label, published, created_at`,
            [user, resolved.id, resolved.label, dataUrl]
          );
          const row = rows[0];
          return {
            id: row.id,
            scene: row.scene,
            sceneLabel: row.scene_label,
            published: row.published,
            createdAt: row.created_at,
            dataUrl,
          };
        });
      });

      // Current user's photo history (no image blobs — fetched lazily via /image).
      app.get('/api/photos', async (req, res) => {
        let user: string;
        try {
          user = currentUser(req);
        } catch {
          res.status(401).json({ error: 'Not authenticated' });
          return;
        }
        const { rows } = await appkit.lakebase.query<
          Pick<PhotoRow, 'id' | 'scene' | 'scene_label' | 'published' | 'published_at' | 'created_at'>
        >(
          `SELECT id, scene, scene_label, published, published_at, created_at
           FROM photobooth.photos
           WHERE owner_email = $1
           ORDER BY created_at DESC`,
          [user]
        );
        res.json(
          rows.map((r) => ({
            id: r.id,
            scene: r.scene,
            sceneLabel: r.scene_label,
            published: r.published,
            publishedAt: r.published_at,
            createdAt: r.created_at,
          }))
        );
      });

      // Public gallery — only voluntarily published photos.
      app.get('/api/gallery', async (req, res) => {
        let user = '';
        try {
          user = currentUser(req);
        } catch {
          /* anonymous browsing still allowed for published content */
        }
        const { rows } = await appkit.lakebase.query<
          Pick<PhotoRow, 'id' | 'owner_email' | 'scene_label' | 'published_at' | 'created_at'>
        >(
          `SELECT id, owner_email, scene_label, published_at, created_at
           FROM photobooth.photos
           WHERE published = TRUE
           ORDER BY published_at DESC NULLS LAST, created_at DESC`
        );
        res.json(
          rows.map((r) => ({
            id: r.id,
            sceneLabel: r.scene_label,
            owner: displayName(r.owner_email),
            mine: r.owner_email === user,
            publishedAt: r.published_at,
            createdAt: r.created_at,
          }))
        );
      });

      // Serve a photo's bytes. Access: the owner always; everyone else only if published.
      app.get('/api/photos/:id/image', async (req, res) => {
        let user = '';
        try {
          user = currentUser(req);
        } catch {
          /* anonymous */
        }
        const id = req.params.id;
        const { rows } = await appkit.lakebase.query<Pick<PhotoRow, 'owner_email' | 'published' | 'image_data'>>(
          `SELECT owner_email, published, image_data FROM photobooth.photos WHERE id = $1`,
          [id]
        );
        const row = rows[0];
        if (!row) {
          res.status(404).end();
          return;
        }
        if (row.owner_email !== user && !row.published) {
          res.status(403).end();
          return;
        }
        const match = /^data:(image\/[a-z]+);base64,(.*)$/s.exec(row.image_data);
        if (!match) {
          res.status(500).end();
          return;
        }
        res.setHeader('Content-Type', match[1]);
        res.setHeader('Cache-Control', 'private, max-age=86400');
        res.send(Buffer.from(match[2], 'base64'));
      });

      // Publish / unpublish — owner only.
      app.post('/api/photos/:id/publish', (req, res) => void setPublished(req, res, true));
      app.post('/api/photos/:id/unpublish', (req, res) => void setPublished(req, res, false));

      async function setPublished(req: Request, res: Response, publish: boolean) {
        let user: string;
        try {
          user = currentUser(req);
        } catch {
          res.status(401).json({ error: 'Not authenticated' });
          return;
        }
        const { rows } = await appkit.lakebase.query<Pick<PhotoRow, 'id'>>(
          `UPDATE photobooth.photos
           SET published = $2, published_at = CASE WHEN $2 THEN NOW() ELSE NULL END
           WHERE id = $1 AND owner_email = $3
           RETURNING id`,
          [req.params.id, publish, user]
        );
        if (rows.length === 0) {
          res.status(404).json({ error: 'Photo not found' });
          return;
        }
        res.json({ id: rows[0].id, published: publish });
      }

      // Permanently delete — owner only.
      app.delete('/api/photos/:id', async (req, res) => {
        let user: string;
        try {
          user = currentUser(req);
        } catch {
          res.status(401).json({ error: 'Not authenticated' });
          return;
        }
        const { rows } = await appkit.lakebase.query<Pick<PhotoRow, 'id'>>(
          `DELETE FROM photobooth.photos WHERE id = $1 AND owner_email = $2 RETURNING id`,
          [req.params.id, user]
        );
        if (rows.length === 0) {
          res.status(404).json({ error: 'Photo not found' });
          return;
        }
        res.status(204).end();
      });
    });
  },
}).catch((err) => {
  console.error(err);
  process.exit(1);
});

function displayName(email: string): string {
  const name = email.split('@')[0] ?? email;
  return name
    .split(/[.\-_]/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ');
}
