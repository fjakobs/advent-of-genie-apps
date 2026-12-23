import type { IncomingMessage, ServerResponse } from 'node:http';
// Built by `pnpm run build:server` (tsdown) during the Vercel build; see vercel.json.
import app from '../dist/app.mjs';

export default function handler(req: IncomingMessage, res: ServerResponse) {
  // Vercel rewrites preserve the target path in a query parameter.
  const url = new URL(req.url || '/', 'http://localhost');
  const route = url.searchParams.get('__route');
  const health = url.searchParams.has('__health');
  url.searchParams.delete('__health');
  url.searchParams.delete('__route');
  if (health) req.url = `/health${url.search}`;
  else if (route !== null) req.url = `/api/${route}${url.search}`;
  return app(req, res);
}
