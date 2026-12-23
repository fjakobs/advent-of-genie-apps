/** Narrowing helpers for untyped JSON (no type assertions). */
export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
export const field = (v: unknown, k: string): unknown => (isRecord(v) ? v[k] : undefined);
