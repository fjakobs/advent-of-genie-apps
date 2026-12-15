import { createApp, analytics, server } from '@databricks/appkit';
import type { Request, Response } from 'express';
import { generateSlides, slidesStatus } from './imageGeneration';
import { createSession, getSession } from './sessionStore';
import { attachWebSocketHub } from './wsHub';

function codeParam(req: Request): string {
  return String(req.params.code ?? '');
}

await createApp({
  plugins: [analytics(), server({ bodyLimit: '25mb' })],
  onPluginsReady(appkit) {
    appkit.server.extend((app) => {
      // --- slide artwork (AI-generated backdrops) ---------------------------
      app.get('/api/slides/status', (_req: Request, res: Response): void => {
        res.json({ slides: slidesStatus() });
      });

      // One-shot generator for the six cinematic backdrops. Streams NDJSON
      // progress with heartbeats so long image calls don't trip proxy timeouts.
      app.post('/api/slides/generate', (req: Request, res: Response): void => {
        const force = req.query.force === '1' || req.query.force === 'true';
        res.setHeader('Content-Type', 'application/x-ndjson');
        res.flushHeaders();
        const safeWrite = (line: string): void => {
          if (!res.writableEnded) {
            try {
              res.write(line);
            } catch {
              /* client went away — generation continues server-side */
            }
          }
        };
        const heartbeat = setInterval(() => safeWrite('\n'), 10_000);
        generateSlides(force, (p) => safeWrite(JSON.stringify({ progress: p }) + '\n'))
          .then((results) => {
            if (!res.writableEnded) res.end(JSON.stringify({ done: true, results }) + '\n');
          })
          .catch((err) => {
            if (!res.writableEnded)
              res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }) + '\n');
          })
          .finally(() => clearInterval(heartbeat));
      });

      // --- session bootstrap (everything else happens over WebSocket) -------

      // Presenter creates a session and gets a short code (to show the QR).
      app.post('/api/session/create', (_req: Request, res: Response): void => {
        res.json({ code: createSession().code });
      });

      // Participant join page checks a code before opening the socket.
      app.get('/api/session/:code/exists', (req: Request, res: Response): void => {
        res.json({ exists: !!getSession(codeParam(req)) });
      });
    });

    // The HTTP server is created when AppKit calls listen(), right after this
    // callback returns. Attach the WebSocket hub as soon as it's available.
    const tryAttach = (): void => {
      try {
        attachWebSocketHub(appkit.server.getServer());
        console.log('[wsHub] WebSocket hub attached on /api/ws');
      } catch {
        setTimeout(tryAttach, 20);
      }
    };
    setTimeout(tryAttach, 0);
  },
}).catch(console.error);
