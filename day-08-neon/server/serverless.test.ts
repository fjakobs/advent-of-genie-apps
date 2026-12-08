import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, expect, test } from 'vitest';
import handler from '../api/index.js';
let server: Server;
let url: string;
beforeAll(async () => {
  server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No server address');
  url = `http://127.0.0.1:${address.port}`;
});
afterAll(() => server?.close());
test('rewritten Vercel API requests still pass through authentication', async () => {
  const res = await fetch(`${url}/api/index?__route=profile`, { headers: { 'x-forwarded-user': 'spoofed' } });
  expect(res.status).toBe(401);
  expect(await res.json()).toEqual({ error: 'Not signed in' });
});
