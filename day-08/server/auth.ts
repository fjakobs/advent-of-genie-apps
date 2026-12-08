import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { Request, Response, NextFunction } from 'express';

const cookieName = 'fitting_session';
let keySet: ReturnType<typeof createRemoteJWKSet> | undefined;
async function verify(token: string): Promise<string> {
  const base = process.env.NEON_AUTH_BASE_URL?.replace(/\/$/, '');
  if (!base) throw new Error('NEON_AUTH_BASE_URL is not configured');
  keySet ??= createRemoteJWKSet(new URL(`${base}/.well-known/jwks.json`));
  const origin = new URL(base).origin;
  const { payload } = await jwtVerify(token, keySet, { algorithms: ['EdDSA'], issuer: origin, audience: origin });
  if (!payload.sub || !payload.exp || payload.role !== 'authenticated' || payload.banned === true) throw new Error('Invalid user claims');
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
