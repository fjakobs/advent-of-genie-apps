import { field, isRecord } from '../../shared/audio/json';
/**
 * Small authenticated REST client for the workspace AI Gateway, used only by audio evaluation.
 * Paths are fixed constants and model names come from the server allow-list; nothing in a
 * request can choose a URL or a model. Errors are classified for the capability report.
 */
export type ProbeFailure = 'invalid_payload' | 'unsupported_modality' | 'permissions' | 'timeout' | 'unavailable' | 'rate_limited' | 'error';

export const GATEWAY_PATHS = {
  // Neon AI Gateway paths (the Databricks version calls /ai-gateway/openai/… and /ai-gateway/mlflow/…).
  openaiResponses: '/openai/v1/responses',
  chat: '/v1/chat/completions',
} as const;
export type GatewayPath = (typeof GATEWAY_PATHS)[keyof typeof GATEWAY_PATHS];

/** Models audio evaluation may use. Requests never name a model. */
export const LISTENER_MODELS = {
  // Neon names the Databricks system models without the `system.ai.` prefix.
  astra: 'gpt-6-3-astra',
  carbon: 'gemini-4-carbon',
  hydrogen: 'gemini-4-hydrogen',
} as const;

export class GatewayCallError extends Error {
  constructor(
    readonly kind: ProbeFailure,
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

export interface GatewayClient {
  post(path: GatewayPath, body: unknown, timeoutMs: number): Promise<unknown>;
}

function normalizeHost(h: string): string {
  const withScheme = /^https?:\/\//.test(h) ? h : `https://${h}`;
  return withScheme.replace(/\/+$/, '');
}

export function classify(status: number, text: string): ProbeFailure {
  const t = text.toLowerCase();
  if (status === 401 || status === 403) return 'permissions';
  if (status === 429 || t.includes('rate limit')) return 'rate_limited';
  if (status === 404 || t.includes('does not exist')) return 'unavailable';
  if (/(audio|modalit|input_audio|audio_url|content type|not supported|unsupported)/.test(t)) return 'unsupported_modality';
  if (status === 400 || status === 422) return 'invalid_payload';
  if (status >= 500) return 'unavailable';
  return 'error';
}

/** Short, content-free reason for reports (no prompt, audio or token). */
export function shortReason(text: string): string {
  try {
    const j: unknown = JSON.parse(text);
    if (isRecord(j)) {
      const em = field(j.error, 'message');
      const msg = typeof j.message === 'string' ? j.message : typeof em === 'string' ? em : null;
      if (msg) return msg.slice(0, 240);
    }
  } catch {
    /* not JSON */
  }
  return text.replace(/data:[^"\s]+/g, '[data]').slice(0, 240);
}

export class RestGateway implements GatewayClient {
  private readonly host: string;
  constructor(
    host: string,
    private readonly token: string
  ) {
    if (!host) throw new Error('NEON_AI_GATEWAY_BASE_URL is not set.');
    if (!token) throw new Error('No user token was forwarded for this request.');
    this.host = normalizeHost(host);
  }

  async post(path: GatewayPath, body: unknown, timeoutMs: number): Promise<unknown> {
    let resp: Response;
    try {
      resp = await fetch(`${this.host}${path}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')) throw new GatewayCallError('timeout', 'The model took too long', 0);
      throw new GatewayCallError('unavailable', 'Network error reaching the gateway', 0);
    }
    const text = await resp.text();
    if (!resp.ok) throw new GatewayCallError(classify(resp.status, text), shortReason(text), resp.status);
    try {
      return JSON.parse(text);
    } catch {
      throw new GatewayCallError('error', 'Gateway returned non-JSON', resp.status);
    }
  }
}
