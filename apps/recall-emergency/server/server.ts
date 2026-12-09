import { createApp, analytics, ApiError, getExecutionContext, lakebase, server } from '@databricks/appkit';
import type { Request } from 'express';
import { initSchema } from './lib/db';
import type { WsPost } from './lib/security';
import type { RunSql } from './lib/warehouse';
import { registerRoutes } from './routes';

createApp({
  plugins: [analytics(), lakebase(), server()],
  async onPluginsReady(appkit) {
    const db = {
      query: async (text: string, params?: unknown[]) => {
        const r = await appkit.lakebase.query(text, params);
        return { rows: r.rows };
      },
    };
    await initSchema(db);

    // Warehouse SQL as the signed-in principal.
    const runAsUser =
      (req: Request): RunSql =>
      (statement, params) =>
        appkit.asUser(req).analytics.query(statement, params);

    // Model serving and external MCP calls as the signed-in principal (fixed, server-chosen paths only).
    const postAsUser =
      (req: Request): WsPost =>
      (path, body, accept = 'application/json') =>
        appkit.asUser(req).run(async () => {
          const { client } = getExecutionContext();
          try {
            const res = await client.request({
              method: 'POST',
              path,
              headers: new Headers({ 'Content-Type': 'application/json', Accept: accept }),
              body: JSON.stringify(body),
              signal: AbortSignal.timeout(110_000),
            });
            return { ok: true, status: res.status, contentType: res.headers.get('content-type') ?? '', text: await res.text() };
          } catch (err) {
            if (err instanceof ApiError) {
              return { ok: false, status: err.statusCode, contentType: 'text/plain', text: err.message };
            }
            throw err;
          }
        });

    appkit.server.extend((app) => {
      registerRoutes(app, { db, runAsUser, postAsUser });
    });
  },
}).catch(console.error);
