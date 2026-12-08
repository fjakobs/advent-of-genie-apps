import express from 'express';
import { createServer, type Server } from 'node:http';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createSession, requireSession } from './auth.js';
import { registerRoutes } from './routes.js';

let jwks: Server;
let appServer: Server;
let appUrl: string;
let valid: string;
let badAudience: string;
let lastQueryUser: unknown;
beforeAll(async () => {
  const keys = await generateKeyPair('EdDSA');
  const key = { ...(await exportJWK(keys.publicKey)), kid: 'test', alg: 'EdDSA' };
  jwks = createServer((_req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ keys: [key] })); });
  await new Promise<void>((resolve) => jwks.listen(0, '127.0.0.1', resolve));
  const jwksAddress = jwks.address();
  if (!jwksAddress || typeof jwksAddress === 'string') throw new Error('No JWKS address');
  const origin = `http://127.0.0.1:${jwksAddress.port}`;
  process.env.NEON_AUTH_BASE_URL = `${origin}/auth`;
  const makeToken = (audience: string) => new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'EdDSA', kid: 'test' }).setIssuer(origin).setAudience(audience).setSubject('user-123').setExpirationTime('5m').sign(keys.privateKey);
  valid = await makeToken(origin);
  badAudience = await makeToken('wrong-audience');
  const app = express();
  app.use(express.json());
  app.post('/api/session', createSession);
  app.get('/api/protected', requireSession, (_req, res) => { res.json({ user: res.locals.userId }); });
  app.use('/api', requireSession);
  registerRoutes(app, async (_sql, params) => { lastQueryUser = params?.[0]; return { rows: [] }; });
  appServer = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => appServer.once('listening', resolve));
  const appAddress = appServer.address();
  if (!appAddress || typeof appAddress === 'string') throw new Error('No app address');
  appUrl = `http://127.0.0.1:${appAddress.port}`;
});
afterAll(() => { jwks?.close(); appServer?.close(); });

describe('Neon token authentication', () => {
  test('rejects anonymous requests and spoofed identity headers', async () => {
    const res = await fetch(`${appUrl}/api/protected`, { headers: { 'x-forwarded-user': 'victim' } });
    expect(res.status).toBe(401);
  });
  test('validates issuer and audience before issuing a same-origin HttpOnly cookie', async () => {
    const session = (token: string, origin = appUrl) => fetch(`${appUrl}/api/session`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify({ token }) });
    expect((await session(valid, 'http://evil.example')).status).toBe(403);
    expect((await session(badAudience)).status).toBe(401);
    const response = await session(valid);
    expect(response.status).toBe(204);
    const cookie = response.headers.get('set-cookie');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    const protectedResponse = await fetch(`${appUrl}/api/protected`, { headers: { Cookie: cookie!.split(';')[0]! } });
    expect(protectedResponse.status).toBe(200);
    expect(await protectedResponse.json()).toEqual({ user: 'user-123' });
    const items = await fetch(`${appUrl}/api/items`, { headers: { Cookie: cookie!.split(';')[0]!, 'x-forwarded-user': 'victim' } });
    expect(items.status).toBe(200);
    expect(await items.json()).toEqual([]);
    expect(lastQueryUser).toBe('user-123');
  });
});
