import type { ReactNode } from 'react';
import { Card, CardContent, Skeleton, Alert, AlertTitle, AlertDescription, Empty } from '@databricks/appkit-ui/react';
import { AlertTriangle, Inbox } from 'lucide-react';

/** Eyebrow + title + optional description block used atop each section. */
export function SectionHeading({
  eyebrow,
  title,
  description,
  icon,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
      <div className="min-w-0">
        {eyebrow && (
          <div className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.08em] text-secondary mb-2">
            {icon}
            <span>{eyebrow}</span>
          </div>
        )}
        <h2 className="text-[28px] leading-[36px] font-bold tracking-[-0.02em] text-foreground">{title}</h2>
        {description && <p className="mt-1 text-muted-foreground max-w-2xl">{description}</p>}
      </div>
      {action}
    </div>
  );
}

/** A single KPI tile composed from primitives (AppKit ships no KpiCard). */
export function KpiCard({
  label,
  value,
  unit,
  sub,
  accent = false,
  loading = false,
  icon,
  text = false,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  sub?: ReactNode;
  accent?: boolean;
  loading?: boolean;
  icon?: ReactNode;
  /** Set for word values (names) so they shrink and truncate instead of overflowing. */
  text?: boolean;
}) {
  return (
    <Card className={accent ? 'border-secondary/40 bg-accent/50' : undefined}>
      <CardContent className="p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-bold uppercase tracking-[0.08em] text-muted-foreground">{label}</span>
          {icon && <span className="text-secondary shrink-0">{icon}</span>}
        </div>
        {loading ? (
          <Skeleton className="h-9 w-28 mt-3" />
        ) : (
          <div className="mt-2 flex items-baseline gap-1.5 min-w-0">
            <span
              className={
                text
                  ? 'text-[22px] leading-[30px] font-bold tracking-[-0.01em] text-foreground truncate'
                  : 'aog-mono text-[32px] leading-[40px] font-bold tracking-[-0.025em] text-foreground tabular-nums truncate'
              }
              title={typeof value === 'string' ? value : undefined}
            >
              {value}
            </span>
            {unit && <span className="text-sm font-medium text-muted-foreground shrink-0">{unit}</span>}
          </div>
        )}
        {sub && !loading && <div className="mt-1 text-sm text-muted-foreground truncate">{sub}</div>}
      </CardContent>
    </Card>
  );
}

/** Inline error panel — never leave a data view blank on failure. */
export function QueryError({ message }: { message: string }) {
  return (
    <Alert variant="destructive">
      <AlertTriangle className="h-4 w-4" />
      <AlertTitle>Mission control couldn&apos;t reach the data sleigh</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}

export function EmptyState({ title, description }: { title: string; description?: string }) {
  return (
    <Empty className="py-10">
      <div className="flex flex-col items-center gap-2 text-center">
        <Inbox className="h-8 w-8 text-muted-foreground" />
        <p className="font-semibold text-foreground">{title}</p>
        {description && <p className="text-sm text-muted-foreground max-w-sm">{description}</p>}
      </div>
    </Empty>
  );
}

/** Chart loading skeleton with a fixed height so layout doesn't jump. */
export function ChartSkeleton({ height = 300 }: { height?: number }) {
  return <Skeleton className="w-full" style={{ height }} />;
}
