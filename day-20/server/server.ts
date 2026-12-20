import { createApp, server } from '@databricks/appkit';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { IncomingMessage } from 'node:http';
import { z } from 'zod';

/**
 * Authored cinematic settings (camera keyframes and per-world look settings)
 * are saved as one JSON document next to the app, so an authoring session can
 * be restored and shared by everyone who opens the app.
 */
const CONFIG_DIR = path.resolve(process.cwd(), '.scene-data');
const CONFIG_FILE = path.join(CONFIG_DIR, 'scene-config.json');
const MAX_BODY = 256 * 1024;

const vec3 = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);
const worldId = z.enum(['alpine', 'frozen', 'workshop']);
const worldParams = z.object({
  fog: z.number().min(0).max(3),
  sun: z.number().min(0).max(3),
  ambient: z.number().min(0).max(3),
  local: z.number().min(0).max(3),
  particles: z.number().min(0).max(1),
});
const sceneConfig = z.object({
  version: z.literal(1),
  duration: z.number().min(10).max(600),
  keys: z
    .array(
      z.object({
        world: worldId,
        time: z.number().min(0).max(600),
        position: vec3,
        target: vec3,
        fov: z.number().min(10).max(120),
        roll: z.number().min(-3.2).max(3.2),
      }),
    )
    .min(2)
    .max(200),
  params: z.object({ alpine: worldParams, frozen: worldParams, workshop: worldParams }),
});

function parseJson(text: string): unknown {
  const value: unknown = JSON.parse(text);
  return value;
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function hostnameOf(value: string | undefined): string | null {
  if (!value) return null;
  const first = value.split(',')[0]?.trim();
  if (!first) return null;
  try {
    return new URL(first.includes('://') ? first : `http://${first}`).hostname;
  } catch {
    return null;
  }
}

function sameOrigin(headers: IncomingMessage['headers']): boolean {
  const origin = headers.origin;
  if (!origin) return true;
  const originHost = hostnameOf(origin);
  const fwd = headers['x-forwarded-host'];
  const host = hostnameOf(Array.isArray(fwd) ? fwd[0] : fwd) ?? hostnameOf(headers.host);
  return originHost !== null && originHost === host;
}

createApp({
  plugins: [server()],
  onPluginsReady(appkit) {
    appkit.server.extend((app) => {
      app.get('/api/scene-config', async (_req, res) => {
        try {
          const raw = await readFile(CONFIG_FILE, 'utf8');
          const parsed = sceneConfig.safeParse(JSON.parse(raw));
          if (!parsed.success) {
            res.status(404).json({ error: 'No saved scene' });
            return;
          }
          res.json(parsed.data);
        } catch {
          res.status(404).json({ error: 'No saved scene' });
        }
      });

      app.post('/api/scene-config', async (req, res) => {
        if (!sameOrigin(req.headers)) {
          res.status(403).json({ error: 'Forbidden' });
          return;
        }
        try {
          const existing: unknown = req.body;
          const body =
            existing && typeof existing === 'object' && Object.keys(existing).length > 0
              ? existing
              : parseJson(await readBody(req));
          const parsed = sceneConfig.safeParse(body);
          if (!parsed.success) {
            res.status(400).json({ error: 'Invalid scene settings' });
            return;
          }
          await mkdir(CONFIG_DIR, { recursive: true });
          await writeFile(CONFIG_FILE, JSON.stringify(parsed.data, null, 2), 'utf8');
          res.json({ ok: true, savedAt: new Date().toISOString() });
        } catch (error) {
          console.error('scene-config save failed', error);
          res.status(400).json({ error: 'Could not save scene settings' });
        }
      });
    });
  },
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
