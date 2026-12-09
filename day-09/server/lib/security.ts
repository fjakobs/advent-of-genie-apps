import type { Request, Response, NextFunction } from 'express';

function hostnameOf(value: string | undefined): string | null {
  if (!value) return null;
  const first = value.split(',')[0]?.trim();
  if (!first) return null;
  try {
    return new URL(first.includes('://') ? first : `http://${first}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Rejects state-changing requests whose Origin doesn't match the app's own host. */
export function sameOriginGuard(req: Request, res: Response, next: NextFunction) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const origin = req.header('origin');
  if (!origin) return next();
  const originHost = hostnameOf(origin);
  const appHost = hostnameOf(req.header('x-forwarded-host')) ?? hostnameOf(req.header('host'));
  if (!originHost || !appHost || originHost !== appHost) {
    res.status(403).json({ error: 'Request origin not allowed.' });
    return;
  }
  next();
}

export class HttpError extends Error {
  constructor(
    public status: number,
    public publicMessage: string,
    detail?: string,
  ) {
    super(detail ?? publicMessage);
  }
}

export function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v || !v.trim()) {
    throw new HttpError(500, `The app setting ${name} is not configured.`);
  }
  return v.trim();
}

export function actorOf(req: Request): string {
  return req.header('x-forwarded-email') ?? req.header('x-forwarded-user') ?? 'Santa (signed-in user)';
}

export interface WsResponse {
  ok: boolean;
  status: number;
  contentType: string;
  text: string;
}
/** POSTs JSON to a fixed workspace API path as the signed-in principal. */
export type WsPost = (path: string, body: unknown, accept?: string) => Promise<WsResponse>;
