import { useState } from 'react';
import { Button, Skeleton, Spinner } from '@databricks/appkit-ui/react';
import { ExternalLink, Search } from 'lucide-react';
import { fmtDate } from '@/lib/format';

export interface RecallDetail {
  recall_number: string;
  recall_date: string;
  title: string;
  description: string;
  url: string;
  hazards: string;
  injuries: string;
  remedies: string;
  consumer_contact: string;
  image_url: string;
}

interface Props {
  recall: RecallDetail | null;
  loading: boolean;
  error: string | null;
  contained: boolean;
  investigated: boolean;
  running: boolean;
  onInvestigate: () => void;
}

/** One labelled line of the notice: label column on the left, text on the right. */
function NoticeRow({ label, tone, children }: { label: string; tone?: 'hazard' | 'remedy'; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-1 border-t border-border py-4 sm:grid-cols-[148px_1fr] sm:gap-6">
      <dt
        className={`text-sm font-semibold ${
          tone === 'hazard' ? 'text-primary' : tone === 'remedy' ? 'text-evergreen' : 'text-muted-foreground'
        }`}
      >
        {label}
      </dt>
      <dd className="min-w-0 text-[15px] leading-6 text-foreground">{children}</dd>
    </div>
  );
}

export function RecallAlert({ recall, loading, error, contained, investigated, running, onInvestigate }: Props) {
  const [showRemedy, setShowRemedy] = useState(false);

  if (loading) {
    return (
      <div className="rounded-2xl border border-border bg-card shadow-card">
        <Skeleton className="h-12 w-full rounded-b-none rounded-t-2xl" />
        <div className="space-y-4 p-6 sm:p-8">
          <Skeleton className="h-9 w-4/5" />
          <Skeleton className="h-24 w-full" />
        </div>
      </div>
    );
  }
  if (error || !recall) {
    return (
      <div role="alert" className="rounded-2xl border border-border bg-card p-6 text-sm text-destructive shadow-card">
        Couldn&apos;t load this recall from the CPSC data. {error}
      </div>
    );
  }

  return (
    <section aria-labelledby="recall-title" className="reveal overflow-hidden rounded-2xl border border-border bg-card shadow-card">
      {/* Intake strip: where this notice came from. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 bg-navy px-5 py-3 text-primary-foreground sm:px-8">
        <span className="flex items-center gap-2 whitespace-nowrap text-sm font-semibold">
          <span
            aria-hidden="true"
            className={`h-2.5 w-2.5 rounded-full ${contained ? 'bg-evergreen' : 'pulse-lava bg-lava'}`}
          />
          Incoming recall notice
        </span>
        <span className="whitespace-nowrap font-mono text-sm text-day-text">U.S. CPSC #{recall.recall_number}</span>
        <span className="whitespace-nowrap text-sm text-header-subtle">Published {fmtDate(recall.recall_date)}</span>
        <a
          href={recall.url}
          target="_blank"
          rel="noopener noreferrer"
          className="ml-auto inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap text-sm font-semibold text-primary-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
        >
          Read on cpsc.gov
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_300px]">
        <div className="min-w-0 px-5 pb-6 pt-6 sm:px-8 sm:pb-8">
          <h2
            id="recall-title"
            className="max-w-3xl text-2xl font-bold leading-8 tracking-[-0.02em] text-foreground sm:text-[28px] sm:leading-9"
          >
            {recall.title}
          </h2>

          <dl className="mt-6">
            <NoticeRow label="Hazard" tone="hazard">
              {recall.hazards || '—'}
            </NoticeRow>
            <NoticeRow label="Official remedy" tone="remedy">
              <span className={showRemedy ? '' : 'line-clamp-3'}>{recall.remedies || '—'}</span>
              {recall.remedies.length > 200 && (
                <button
                  type="button"
                  onClick={() => setShowRemedy((v) => !v)}
                  className="mt-1 block w-fit whitespace-nowrap text-sm font-semibold text-evergreen underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {showRemedy ? 'Show less' : 'Read full remedy'}
                </button>
              )}
            </NoticeRow>
            {recall.injuries && <NoticeRow label="Reported incidents">{recall.injuries}</NoticeRow>}
            <NoticeRow label="Product">
              <span className="line-clamp-3 text-sm leading-[22px] text-muted-foreground">{recall.description}</span>
            </NoticeRow>
          </dl>

          {!investigated && (
            <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
              <Button size="lg" onClick={onInvestigate} disabled={running} className="h-12 px-6 text-[15px] font-semibold">
                {running ? <Spinner className="h-4 w-4" /> : <Search className="h-4 w-4" aria-hidden="true" />}
                {running ? 'Investigating…' : 'Investigate recall'}
              </Button>
              <span className="text-sm text-muted-foreground">Checks Santa&apos;s catalog, stock and shipments.</span>
            </div>
          )}
        </div>

        <aside className="relative flex flex-col items-center gap-4 border-t border-border bg-oat px-5 py-6 sm:px-8 lg:border-l lg:border-t-0">
          {recall.image_url ? (
            <figure className="w-full max-w-[260px] rotate-[-1.5deg] rounded-sm bg-card p-2.5 pb-3 shadow-hover motion-reduce:rotate-0">
              <div className="flex aspect-square items-center justify-center overflow-hidden bg-oat">
                <img
                  src={recall.image_url}
                  alt={`Recalled product: ${recall.title}`}
                  className="h-full w-full object-contain p-2"
                  loading="eager"
                />
              </div>
              <figcaption className="mt-2 text-center text-xs text-muted-foreground">Recalled product · photo U.S. CPSC</figcaption>
            </figure>
          ) : (
            <p className="text-sm text-muted-foreground">No product photo in the CPSC record.</p>
          )}
          <span
            role="status"
            className={`rotate-[-4deg] whitespace-nowrap rounded-md border-2 px-3 py-1 font-mono text-sm font-bold uppercase tracking-[0.08em] transition-colors duration-500 motion-reduce:rotate-0 ${
              contained ? 'border-evergreen text-evergreen' : 'border-primary text-primary'
            }`}
          >
            {contained ? 'Contained' : 'Action required'}
          </span>
        </aside>
      </div>
    </section>
  );
}
