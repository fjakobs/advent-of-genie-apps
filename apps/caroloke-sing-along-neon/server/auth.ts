import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { Request, Response, NextFunction } from 'express';
import type { QueryFn } from './db';

const cookieName = 'caroloke_session';
let keySet: ReturnType<typeof createRemoteJWKSet> | undefined;
async function verify(token: string): Promise<string> {
  const base = process.env.NEON_AUTH_BASE_URL?.replace(/\/$/, '');
  if (!base) throw new Error('NEON_AUTH_BASE_URL is not configured');
  keySet ??= createRemoteJWKSet(new URL(`${base}/.well-known/jwks.json`));
  const origin = new URL(base).origin;
  const { payload } = await jwtVerify(token, keySet, { algorithms: ['EdDSA'], issuer: origin, audience: origin });
  if (!payload.sub || !payload.exp || payload.role !== 'authenticated') throw new Error('Invalid user claims');
  return payload.sub;
}
const cookieOptions = { httpOnly: true, sameSite: 'strict' as const, secure: process.env.NODE_ENV === 'production', path: '/' };
export async function createSession(req: Request, res: Response) {
  const origin = req.header('origin');
  try {
    if (!origin || new URL(origin).host !== req.header('host')) { res.status(403).json({ error: 'Forbidden' }); return; }
    const token: unknown = req.body?.token;
    if (typeof token !== 'string' || token.length > 8192) throw new Error('Invalid token');
    await verify(token);
    res.cookie(cookieName, token, { ...cookieOptions, maxAge: 15 * 60 * 1000 });
    res.status(204).end();
  } catch { res.status(401).json({ error: 'Not signed in' }); }
}
export function clearSession(_req: Request, res: Response) {
  res.clearCookie(cookieName, cookieOptions).status(204).end();
}
export async function requireSession(req: Request, res: Response, next: NextFunction) {
  const token = req.headers.cookie?.split(';').map((s) => s.trim()).find((s) => s.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
  if (!token) { res.status(401).json({ error: 'Not signed in' }); return; }
  try { res.locals.userId = await verify(token); next(); }
  catch { res.status(401).json({ error: 'Not signed in' }); }
}

// The JWT's role is the Postgres role "authenticated", not the Better Auth
// user role. Consult authoritative state on every request, including bans.
export function loadAccess(query: QueryFn) {
  return async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await query('SELECT role, banned FROM neon_auth."user" WHERE id::text = $1', [res.locals.userId]);
      const user = result.rows[0] as { role?: unknown; banned?: unknown } | undefined;
      if (!user || (user.banned !== false && user.banned !== null)) { res.status(403).json({ error: 'Access denied' }); return; }
      res.locals.role = user.role === 'admin' ? 'admin' : user.role === 'approved' ? 'approved' : 'pending';
      next();
    } catch {
      res.status(503).json({ error: 'Unable to check access' });
    }
  };
}
export function requireApproval(_req: Request, res: Response, next: NextFunction) {
  if (res.locals.role !== 'admin' && res.locals.role !== 'approved') { res.status(403).json({ error: 'Waiting for approval' }); return; }
  next();
}
export function requireAdmin(_req: Request, res: Response, next: NextFunction) {
  if (res.locals.role !== 'admin') { res.status(403).json({ error: 'Admin access required' }); return; }
  next();
}
