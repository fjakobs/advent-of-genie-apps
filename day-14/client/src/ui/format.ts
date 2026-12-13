import type { FacilityStatus } from '../../../shared/sim-types';

const nf = new Intl.NumberFormat('en-US');

export function num(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return digits ? v.toFixed(digits) : nf.format(Math.round(v));
}

export function pct(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return `${Math.round(v * 100)}%`;
}

export function duration(min: number | null | undefined): string {
  if (min === null || min === undefined || Number.isNaN(min)) return '—';
  const m = Math.max(0, Math.round(min));
  if (m >= 600) return '> 10 h';
  const h = Math.floor(m / 60);
  return h ? `${h} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
}

export function countdown(min: number): string {
  const s = Math.max(0, Math.floor(min * 60));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export const STATUS_LABEL: Record<FacilityStatus, string> = {
  running: 'Running',
  starved: 'Waiting for input',
  blocked: 'Output blocked',
  brownout: 'Low power',
  dark: 'No power',
  broken: 'Damaged',
  idle: 'Done',
};

export type Tone = 'ok' | 'warn' | 'bad' | 'idle';
export const STATUS_TONE: Record<FacilityStatus, Tone> = {
  running: 'ok',
  starved: 'warn',
  blocked: 'warn',
  brownout: 'warn',
  dark: 'bad',
  broken: 'bad',
  idle: 'idle',
};

export const TONE_DOT: Record<Tone, string> = {
  ok: 'bg-success',
  warn: 'bg-warning',
  bad: 'bg-destructive',
  idle: 'bg-muted-foreground',
};
export const TONE_TEXT: Record<Tone, string> = {
  ok: 'text-success',
  warn: 'text-warning',
  bad: 'text-destructive',
  idle: 'text-muted-foreground',
};
