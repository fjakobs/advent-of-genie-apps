import { useState } from 'react';
import { Skeleton, Spinner } from '@databricks/appkit-ui/react';
import { Check, ChevronDown, CircleCheck, CircleMinus, X } from 'lucide-react';
import type { Extraction, Matched, Matches } from '@/lib/api';
import { fmt } from '@/lib/format';
import { STEPS, type StepKey } from '@/lib/steps';

interface StepState {
  status: 'idle' | 'running' | 'done' | 'error';
  detail?: string;
  ms?: number | null;
}

export function StepList({ steps, error }: { steps: Record<StepKey, StepState>; error: string | null }) {
  return (
    <ol className="space-y-2" aria-live="polite">
      {STEPS.map((s, i) => {
        const st = steps[s.key];
        if (st.status === 'idle') return null;
        return (
          <li key={s.key} className="reveal flex items-start gap-3 text-sm" style={{ animationDelay: `${i * 40}ms` }}>
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center">
              {st.status === 'running' && <Spinner className="h-4 w-4 text-primary" />}
              {st.status === 'done' && <Check className="h-4 w-4 text-evergreen" aria-label="Done" />}
              {st.status === 'error' && <X className="h-4 w-4 text-destructive" aria-label="Failed" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className={st.status === 'running' ? 'font-semibold text-foreground' : 'text-foreground'}>
                {s.label}
              </span>
              <span className="ml-2 rounded-sm bg-oat-medium px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                {s.how}
              </span>
              {st.detail && <span className="mt-0.5 block text-muted-foreground">{st.detail}</span>}
              {st.status === 'error' && error && <span className="mt-0.5 block text-destructive">{error}</span>}
            </span>
            {st.ms != null && (
              <span className="tabular shrink-0 whitespace-nowrap font-mono text-xs text-muted-foreground">
                {fmt.seconds(st.ms)}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

const CHIP_LIMIT = 8;

/** What the AI pulled out of the recall: the identifiers the catalog search used. */
function LookingFor({ extraction }: { extraction: Extraction }) {
  const [showAll, setShowAll] = useState(false);
  const all = [
    ...extraction.brands.map((v) => ({ k: 'Brand', v })),
    ...extraction.model_numbers.map((v) => ({ k: 'Model', v })),
    ...extraction.identifiers.filter((v) => v.length <= 40).map((v) => ({ k: 'Code', v })),
  ].filter((c, i, arr) => arr.findIndex((o) => o.v.toLowerCase() === c.v.toLowerCase()) === i);
  const chips = showAll ? all : all.slice(0, CHIP_LIMIT);
  const row = 'grid grid-cols-1 gap-1 border-t border-border py-4 first:border-t-0 sm:grid-cols-[148px_1fr] sm:gap-6';
  return (
    <dl className="bg-oat px-5 py-2 sm:px-8">
      <div className={row}>
        <dt className="text-sm font-semibold text-muted-foreground">Recall in brief</dt>
        <dd className="text-[15px] leading-6 text-foreground">{extraction.summary}</dd>
      </div>
      {all.length > 0 && (
        <div className={row}>
          <dt className="text-sm font-semibold text-muted-foreground">Searched for</dt>
          <dd className="flex flex-wrap gap-1.5">
            {chips.map((c) => (
              <span
                key={`${c.k}-${c.v}`}
                className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md border border-border bg-card px-2 text-xs"
              >
                <span className="text-muted-foreground">{c.k}</span>
                <span className="font-mono font-medium text-foreground">{c.v}</span>
              </span>
            ))}
            {all.length > CHIP_LIMIT && (
              <button
                type="button"
                onClick={() => setShowAll((v) => !v)}
                className="inline-flex h-7 items-center whitespace-nowrap px-1 text-xs font-semibold text-evergreen hover:underline focus-visible:outline-2 focus-visible:outline-ring"
              >
                {showAll ? 'Show fewer' : `+${all.length - CHIP_LIMIT} more`}
              </button>
            )}
          </dd>
        </div>
      )}
      {extraction.hazard_mechanism && (
        <div className={row}>
          <dt className="text-sm font-semibold text-primary">Hazard part</dt>
          <dd className="text-[15px] leading-6 text-foreground">{extraction.hazard_mechanism}</dd>
        </div>
      )}
    </dl>
  );
}

/** AI evidence sometimes says "null" or "n/a" for a missing field. */
function clean(v: string): string {
  const t = v.trim();
  return !t || /^(null|none|n\/a|unknown|undefined|-)$/i.test(t) ? 'Not listed' : t;
}

const VERDICT = {
  confirmed: { label: 'Confirmed', stamp: 'border-primary text-primary', dot: 'bg-lava' },
  potential: { label: 'Needs review', stamp: 'border-gold-dark text-gold-dark', dot: 'bg-gold' },
  unaffected: {
    label: 'Ruled out',
    stamp: 'border-dashed border-border-strong text-muted-foreground',
    dot: 'bg-border-strong',
  },
} as const;

function VerdictStamp({ m }: { m: Matched }) {
  const v = VERDICT[m.verdict];
  return (
    <span
      className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md border-2 px-2 font-mono text-xs font-bold uppercase tracking-[0.06em] ${
        m.verdict === 'unaffected' ? '' : '-rotate-2 motion-reduce:rotate-0'
      } ${v.stamp}`}
    >
      {v.label}
      <span className="tabular font-medium normal-case">{fmt.percent(m.confidence)}</span>
    </span>
  );
}

/** Side-by-side comparison: what Santa's catalog says vs. what the recall says, per signal. */
function EvidenceTable({ m }: { m: Matched }) {
  if (m.evidence.length === 0) return null;
  return (
    <div className="mt-4 overflow-x-auto rounded-lg border border-border">
      <table className="w-full min-w-[560px] border-collapse text-sm">
        <caption className="sr-only">Evidence for {m.product_name}</caption>
        <thead>
          <tr className="bg-oat text-left text-xs text-muted-foreground">
            <th scope="col" className="w-36 px-3 py-2 font-semibold">
              Signal
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              Santa&apos;s catalog
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              CPSC recall
            </th>
            <th scope="col" className="w-24 px-3 py-2 text-right font-semibold">
              Points to
            </th>
          </tr>
        </thead>
        <tbody>
          {m.evidence.map((e) => (
            <tr key={`${e.signal}-${e.catalog}`} className="border-t border-border align-top">
              <th scope="row" className="px-3 py-2.5 text-left font-semibold text-foreground">
                {e.signal}
              </th>
              <td className="px-3 py-2.5 text-foreground">{clean(e.catalog)}</td>
              <td className="px-3 py-2.5 text-foreground">{clean(e.recall)}</td>
              <td className="whitespace-nowrap px-3 py-2.5 text-right">
                {e.supports ? (
                  <span className="inline-flex items-center gap-1 font-semibold text-primary">
                    <CircleCheck className="h-3.5 w-3.5" aria-hidden="true" /> Match
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-muted-foreground">
                    <CircleMinus className="h-3.5 w-3.5" aria-hidden="true" /> Differs
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MatchRow({ m, index }: { m: Matched; index: number }) {
  return (
    <li
      className="reveal grid grid-cols-1 gap-x-6 gap-y-3 border-t border-border py-5 sm:grid-cols-[1fr_auto]"
      style={{ animationDelay: `${index * 90}ms` }}
    >
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <span className="whitespace-nowrap font-mono font-bold text-foreground">{m.product_id}</span>
          <span aria-hidden="true" className="text-border-strong">
            /
          </span>
          <span className="whitespace-nowrap font-semibold">{m.subcategory || m.category}</span>
        </p>
        <h4 className="mt-1 text-base font-bold leading-6 text-foreground">{m.product_name}</h4>
        <p className="text-sm text-muted-foreground">
          {m.brand} · {m.manufacturer}
        </p>
      </div>
      <div className="sm:justify-self-end">
        <VerdictStamp m={m} />
      </div>
      <div className="min-w-0 sm:col-span-2">
        <EvidenceTable m={m} />
        <p className="mt-3 border-l-2 border-border pl-3 text-sm leading-[22px] text-foreground">{m.reasoning}</p>
      </div>
    </li>
  );
}

export function MatchResults({ extraction, matches }: { extraction: Extraction; matches: Matches | null }) {
  const [showRuledOut, setShowRuledOut] = useState(false);
  const products = matches?.products ?? [];
  const confirmed = products.filter((m) => m.verdict === 'confirmed');
  const potential = products.filter((m) => m.verdict === 'potential');
  const unaffected = products.filter((m) => m.verdict === 'unaffected');
  const flagged = [...confirmed, ...potential];

  return (
    <section
      aria-label="Catalog match review"
      className="reveal overflow-hidden rounded-2xl border border-border bg-card shadow-card"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 bg-navy px-5 py-3 text-primary-foreground sm:px-8">
        <span className="flex items-center gap-2 whitespace-nowrap text-sm font-semibold">
          <span
            aria-hidden="true"
            className={`h-2.5 w-2.5 rounded-full ${!matches ? 'pulse-lava bg-gold' : confirmed.length ? 'bg-lava' : 'bg-evergreen'}`}
          />
          Catalog match review
        </span>
        {matches && (
          <span className="whitespace-nowrap font-mono text-sm text-day-text">
            {matches.candidatesSearched} candidates
          </span>
        )}
        <span className="whitespace-nowrap text-sm text-header-subtle">Judged by AI · verify before acting</span>
        {matches ? (
          <span className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-sm">
            {(['confirmed', 'potential', 'unaffected'] as const).map((k) => (
              <span key={k} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span aria-hidden="true" className={`h-2 w-2 rounded-full ${VERDICT[k].dot}`} />
                <span className="tabular">{products.filter((m) => m.verdict === k).length}</span>
                <span className="text-header-subtle">{VERDICT[k].label.toLowerCase()}</span>
              </span>
            ))}
          </span>
        ) : (
          <span className="ml-auto inline-flex items-center gap-2 whitespace-nowrap text-sm" aria-live="polite">
            <Spinner className="h-4 w-4" /> Searching Santa&apos;s catalog…
          </span>
        )}
      </div>

      <LookingFor extraction={extraction} />

      {!matches ? (
        <div className="space-y-3 border-t border-border px-5 py-6 sm:px-8">
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : products.length === 0 ? (
        <p className="border-t border-border px-5 py-6 text-[15px] text-evergreen-dark sm:px-8">
          No product in Santa&apos;s catalog matched this recall&apos;s identifiers. Nothing to contain.
        </p>
      ) : flagged.length > 0 ? (
        <ol className="border-t border-border px-5 sm:px-8 [&>li:first-child]:border-t-0">
          {flagged.map((m, i) => (
            <MatchRow key={m.product_id} m={m} index={i} />
          ))}
        </ol>
      ) : (
        <p className="border-t border-border px-5 py-6 text-[15px] text-evergreen-dark sm:px-8">
          None of the candidates match this recall. The look-alikes below were ruled out.
        </p>
      )}

      {unaffected.length > 0 && (
        <div className="border-t border-border bg-oat">
          <button
            type="button"
            onClick={() => setShowRuledOut((v) => !v)}
            aria-expanded={showRuledOut}
            className="flex min-h-12 w-full items-center justify-between gap-3 px-5 py-3 text-left text-sm font-semibold text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:px-8"
          >
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="shrink-0">
                {unaffected.length} look-alike product{unaffected.length === 1 ? '' : 's'} ruled out
              </span>
              <span className="hidden min-w-0 truncate font-normal text-muted-foreground sm:inline">
                {unaffected.map((u) => u.product_name).join(', ')}
              </span>
            </span>
            <ChevronDown
              className={`h-4 w-4 shrink-0 transition-transform ${showRuledOut ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>
          {showRuledOut && (
            <ol className="bg-card px-5 sm:px-8">
              {unaffected.map((m, i) => (
                <MatchRow key={m.product_id} m={m} index={i} />
              ))}
            </ol>
          )}
        </div>
      )}
    </section>
  );
}
