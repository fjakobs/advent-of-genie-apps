import type { T } from './i18n';

export const pct = (v: number | null | undefined): string => (v == null || !Number.isFinite(v) ? '—' : `${Math.round(v * 100)}%`);

export function relativeTime(iso: string | null, t: T): string {
  if (!iso) return '—';
  const ms = new Date(iso).getTime() - Date.now();
  if (!Number.isFinite(ms)) return '—';
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return t('inMinutes', { n: min });
  const h = Math.round(min / 60);
  if (h < 24) return t('inHours', { n: h });
  const d = Math.round(h / 24);
  return d === 1 ? t('tomorrow') : t('inDays', { n: d });
}

export function daysUntil(date: string): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(`${date}T00:00:00`);
  return Math.round((d.getTime() - today.getTime()) / 86_400_000);
}

export function examLabel(date: string, t: T): string {
  const n = daysUntil(date);
  if (n <= 0) return t('examToday');
  if (n === 1) return t('examTomorrow');
  return t('examInDays', { n });
}

export function shortDate(date: string, lang: string): string {
  const d = new Date(`${date}T00:00:00`);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString(lang, { day: 'numeric', month: 'short' }) : '—';
}
