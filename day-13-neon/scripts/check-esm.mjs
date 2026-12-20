import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import handler from '../.esm-check/api/index.js';

// Exercise the emitted, unbundled ESM entrypoint just as the function runtime does.
const server = createServer(handler);
server.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}`;
  const health = await fetch(`${url}/api/index?__health=1`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true });
  const protectedApi = await fetch(`${url}/api/index?__route=me`);
  assert.equal(protectedApi.status, 401);
  assert.deepEqual(await protectedApi.json(), { error: 'Not signed in' });
  console.log('Unbundled ESM: health 200, signed-out API 401');
} finally {
  server.close();
  await once(server, 'close');
}
