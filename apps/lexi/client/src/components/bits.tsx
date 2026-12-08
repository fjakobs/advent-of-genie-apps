import { Skeleton } from '@databricks/appkit-ui/react';
import { useI18n, type TKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export const LEVEL_KEYS: TKey[] = ['lvl0', 'lvl1', 'lvl2', 'lvl3', 'lvl4'];
const LEVEL_CLASS = ['bg-border', 'bg-berry', 'bg-gold', 'bg-info', 'bg-evergreen'];

/** Four-step mastery indicator with an accessible label. */
export function MasteryDots({ level, className }: { level: number; className?: string }) {
  const { t } = useI18n();
  const label = t(LEVEL_KEYS[Math.max(0, Math.min(4, level))] ?? 'lvl0');
  return (
    <span className={cn('inline-flex items-center gap-[3px]', className)} role="img" aria-label={label} title={label}>
      {[1, 2, 3, 4].map((i) => (
        <span key={i} className={cn('h-2 w-2 rounded-full', i <= level ? LEVEL_CLASS[level] : 'bg-border')} />
      ))}
    </span>
  );
}

export function Bar({ value, className, tone = 'primary' }: { value: number; className?: string; tone?: 'primary' | 'success' | 'info' }) {
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const toneClass = tone === 'success' ? 'bg-evergreen' : tone === 'info' ? 'bg-info' : 'bg-lava';
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-muted', className)} aria-hidden>
      <div className={cn('h-full rounded-full transition-[width] duration-300', toneClass)} style={{ width: `${v * 100}%` }} />
    </div>
  );
}

export function PageTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 pt-6 pb-4">
      <h1 className="text-[30px] leading-[38px] font-bold tracking-[-0.025em] text-foreground">{children}</h1>
      {action}
    </div>
  );
}

export function ListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-20 w-full rounded-2xl" />
      ))}
    </div>
  );
}

export function ErrorLine({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useI18n();
  return (
    <div role="alert" className="flex items-center justify-between gap-3 rounded-xl bg-error-soft px-4 py-3 text-sm text-destructive">
      <span>{t('errorGeneric')}</span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="min-h-11 font-semibold underline underline-offset-4" title={message}>
          {t('retry')}
        </button>
      )}
    </div>
  );
}
