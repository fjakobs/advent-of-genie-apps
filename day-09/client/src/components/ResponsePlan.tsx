import { useState } from 'react';
import { Button, Checkbox, Label, Spinner } from '@databricks/appkit-ui/react';
import {
  CircleCheck,
  CircleX,
  ExternalLink,
  MessageSquare,
  PackageX,
  Send,
  ShieldCheck,
  Truck,
  Users,
  Warehouse,
} from 'lucide-react';
import { slackResultSchema, type Action, type Incident } from '@/lib/api';
import { fmtTime } from '@/lib/format';

const KIND_ICON: Record<string, typeof Truck> = {
  intercept: Truck,
  hold_dispatch: PackageX,
  quarantine: Warehouse,
  review_hold: ShieldCheck,
  household_notice: Users,
  notify_slack: MessageSquare,
};

type Busy = 'approve' | 'execute' | 'slack' | null;

interface Props {
  incident: Incident;
  slackChannel: string | null;
  busy: Busy;
  error: string | null;
  onApprove: (ids: string[]) => void;
  onExecute: () => void;
  onPublish: () => void;
}

const KIND_LABEL: Record<string, string> = {
  intercept: 'Intercept',
  hold_dispatch: 'Hold dispatch',
  quarantine: 'Quarantine',
  review_hold: 'Review hold',
  household_notice: 'Household notice',
  notify_slack: 'Slack notice',
};

const PRIORITY_TEXT: Record<string, string> = {
  P1: 'text-primary',
  P2: 'text-foreground',
  P3: 'text-muted-foreground',
};

/** Stamp-style status, matching the recall notice. */
function StatusStamp({ a }: { a: Action }) {
  const base =
    'inline-flex h-7 -rotate-2 items-center gap-1 whitespace-nowrap rounded-md border-2 px-2 font-mono text-xs font-bold uppercase tracking-[0.06em] motion-reduce:rotate-0';
  if (a.status === 'completed')
    return (
      <span className={`${base} border-evergreen text-evergreen`} title={`Done at ${fmtTime(a.completed_at)}`}>
        <CircleCheck className="h-3.5 w-3.5" aria-hidden="true" /> Done
      </span>
    );
  if (a.status === 'approved') return <span className={`${base} border-gold-dark text-gold-dark`}>Approved</span>;
  if (a.status === 'failed')
    return (
      <span className={`${base} border-destructive text-destructive`}>
        <CircleX className="h-3.5 w-3.5" aria-hidden="true" /> Failed
      </span>
    );
  return (
    <span className={`${base} rotate-0 border-dashed border-border-strong text-muted-foreground`}>Awaiting Santa</span>
  );
}

/** Detail reads "Intro sentence. Center A 1,234 · Center B 567"; show the breakdown as chips. */
function ActionDetail({ detail }: { detail: string }) {
  const cut = detail.indexOf('. ');
  const rest = cut >= 0 ? detail.slice(cut + 2) : '';
  const items =
    rest.includes(' · ') || /\d$/.test(rest) ? rest.split(' · ').map((x) => /^(.*\S)\s+([\d,]+)$/.exec(x.trim())) : [];
  if (cut < 0 || items.length === 0 || items.some((m) => !m))
    return <p className="mt-1 text-sm leading-[22px] text-muted-foreground">{detail}</p>;
  return (
    <div className="mt-1 space-y-2">
      <p className="text-sm leading-[22px] text-muted-foreground">{detail.slice(0, cut + 1)}</p>
      <ul className="flex flex-wrap gap-1.5" aria-label="By distribution center">
        {items.map((m) =>
          m ? (
            <li
              key={m[1]}
              className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md border border-border bg-oat px-2 text-xs"
            >
              <span className="text-foreground">{m[1]}</span>
              <span className="tabular font-mono font-medium text-foreground">{m[2]}</span>
            </li>
          ) : null
        )}
      </ul>
    </div>
  );
}

function SlackResult({ a }: { a: Action }) {
  const r = slackResultSchema.safeParse(a.result);
  if (!r.success) return null;
  const res = r.data;
  return (
    <div
      className={`reveal mt-4 space-y-3 rounded-lg border p-4 text-sm ${res.ok ? 'border-evergreen bg-evergreen-soft' : 'border-destructive bg-primary-soft'}`}
      role="status"
    >
      <p className={`font-semibold ${res.ok ? 'text-evergreen-dark' : 'text-destructive'}`}>
        {res.ok
          ? `Published to ${res.channel ?? 'Slack'}`
          : `Slack did not accept the notice: ${res.error ?? 'see the response below'}`}
      </p>
      {res.steps && res.steps.length > 0 && (
        <ul className="space-y-1 text-foreground">
          {res.steps.map((s) => (
            <li key={s} className="flex gap-2">
              <span aria-hidden="true">•</span>
              {s}
            </li>
          ))}
        </ul>
      )}
      {res.permalink && (
        <a
          href={res.permalink}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 whitespace-nowrap font-semibold text-evergreen-dark underline-offset-4 hover:underline"
        >
          Open message in Slack <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      )}
      {res.responseText && (
        <details>
          <summary className="cursor-pointer font-semibold text-foreground">Slack response</summary>
          <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-card p-3 font-mono text-xs text-foreground">
            {res.responseText}
          </pre>
        </details>
      )}
      {res.message && (
        <details>
          <summary className="cursor-pointer font-semibold text-foreground">Notice content</summary>
          <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-card p-3 font-mono text-xs text-foreground">
            {res.message}
          </pre>
        </details>
      )}
    </div>
  );
}

export function ResponsePlan({ incident, slackChannel, busy, error, onApprove, onExecute, onPublish }: Props) {
  const proposed = incident.actions.filter((a) => a.status === 'proposed');
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set());
  const selected = proposed.filter((a) => !unchecked.has(a.id)).map((a) => a.id);
  const approvedOps = incident.actions.filter((a) => a.status === 'approved' && a.kind !== 'notify_slack');
  const slack = incident.actions.find((a) => a.kind === 'notify_slack');
  const canPublish = slack && (slack.status === 'approved' || slack.status === 'failed');
  const done = incident.actions.filter((a) => a.status === 'completed').length;
  const total = incident.actions.length;
  const allDone = total > 0 && done === total;

  return (
    <div className="space-y-3">
      <section
        aria-label="Response orders"
        className="reveal overflow-hidden rounded-2xl border border-border bg-card shadow-card"
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 bg-navy px-5 py-3 text-primary-foreground sm:px-8">
          <span className="flex items-center gap-2 whitespace-nowrap text-sm font-semibold">
            <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${allDone ? 'bg-evergreen' : 'bg-gold'}`} />
            Response orders
          </span>
          <span className="whitespace-nowrap font-mono text-sm text-day-text">{total} actions</span>
          <span className="whitespace-nowrap text-sm text-header-subtle">Proposed by AI · Santa decides</span>
          <span
            className="tabular ml-auto whitespace-nowrap font-mono text-sm text-primary-foreground"
            aria-live="polite"
          >
            {done} of {total} done
          </span>
        </div>

        {incident.plan && (
          <div className="px-5 pb-2 pt-6 sm:px-8">
            <h4 className="max-w-3xl text-xl font-bold leading-7 tracking-[-0.01em] text-foreground">
              {incident.plan.headline}
            </h4>
            <p className="mt-2 max-w-3xl text-[15px] leading-6 text-muted-foreground">{incident.plan.summary}</p>
          </div>
        )}

        <ol className="mt-4 px-5 sm:px-8">
          {incident.actions.map((a, idx) => {
            const Icon = KIND_ICON[a.kind] ?? ShieldCheck;
            const checkId = `approve-${a.id}`;
            return (
              <li
                key={a.id}
                className="reveal grid grid-cols-[28px_1fr] gap-x-4 gap-y-3 border-t border-border py-5 sm:grid-cols-[28px_1fr_auto] sm:gap-x-6"
                style={{ animationDelay: `${idx * 70}ms` }}
              >
                <div className="flex h-7 items-center">
                  {a.status === 'proposed' ? (
                    <Checkbox
                      id={checkId}
                      checked={!unchecked.has(a.id)}
                      onCheckedChange={(v) =>
                        setUnchecked((prev) => {
                          const next = new Set(prev);
                          if (v === true) next.delete(a.id);
                          else next.add(a.id);
                          return next;
                        })
                      }
                      aria-label={`Approve: ${a.title}`}
                    />
                  ) : (
                    <span className="tabular font-mono text-sm text-muted-foreground" aria-hidden="true">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                  )}
                </div>

                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-x-2 text-xs">
                    <span className={`font-mono font-bold ${PRIORITY_TEXT[a.priority] ?? PRIORITY_TEXT.P3}`}>
                      {a.priority}
                    </span>
                    <span aria-hidden="true" className="text-border-strong">
                      /
                    </span>
                    <span className="inline-flex items-center gap-1 whitespace-nowrap font-semibold text-muted-foreground">
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      {KIND_LABEL[a.kind] ?? a.kind}
                    </span>
                  </p>
                  {a.status === 'proposed' ? (
                    <Label
                      htmlFor={checkId}
                      className="mt-1 block cursor-pointer text-base font-bold leading-6 text-foreground"
                    >
                      {a.title}
                    </Label>
                  ) : (
                    <p className="mt-1 text-base font-bold leading-6 text-foreground">{a.title}</p>
                  )}
                  <ActionDetail detail={a.detail} />
                  {a.rationale && (
                    <p className="mt-3 border-l-2 border-border pl-3 text-sm leading-[22px] text-foreground">
                      {a.rationale}
                    </p>
                  )}
                  {a.kind === 'notify_slack' && (
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <span className="whitespace-nowrap text-xs text-muted-foreground">
                        Channel: <span className="font-mono text-foreground">{slackChannel ?? 'not configured'}</span>
                      </span>
                      {canPublish && (
                        <Button variant="secondary" onClick={onPublish} disabled={busy !== null} className="h-11">
                          {busy === 'slack' ? (
                            <Spinner className="h-4 w-4" />
                          ) : (
                            <Send className="h-4 w-4" aria-hidden="true" />
                          )}
                          {slack.status === 'failed' ? 'Retry Slack publish' : 'Publish to Slack'}
                        </Button>
                      )}
                    </div>
                  )}
                  {a.kind === 'notify_slack' && <SlackResult a={a} />}
                </div>

                <div className="col-start-2 sm:col-start-3 sm:row-start-1 sm:justify-self-end">
                  <StatusStamp a={a} />
                </div>
              </li>
            );
          })}
        </ol>

        {(proposed.length > 0 || approvedOps.length > 0) && (
          <div className="flex flex-wrap items-center gap-4 border-t border-border bg-oat px-5 py-4 sm:px-8">
            {proposed.length > 0 && (
              <Button
                onClick={() => onApprove(selected)}
                disabled={busy !== null || selected.length === 0}
                className="h-11 px-5"
              >
                {busy === 'approve' && <Spinner className="h-4 w-4" />}
                Approve {selected.length} of {proposed.length} actions
              </Button>
            )}
            {approvedOps.length > 0 && (
              <Button variant="secondary" onClick={onExecute} disabled={busy !== null} className="h-11 px-5">
                {busy === 'execute' && <Spinner className="h-4 w-4" />}
                Carry out {approvedOps.length} approved containment action{approvedOps.length === 1 ? '' : 's'}
              </Button>
            )}
            <p className="min-w-0 flex-1 basis-64 text-xs leading-[18px] text-muted-foreground">
              Containment actions update fictional North Pole records only. Slack posts are real.
            </p>
          </div>
        )}
      </section>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

export function IncidentLog({ events }: { events: Incident['events'] }) {
  if (events.length === 0) return <p className="text-sm text-muted-foreground">No activity yet for this recall.</p>;
  return (
    <ol className="space-y-2">
      {events.map((e) => (
        <li
          key={e.id}
          className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-border py-2 text-sm last:border-0"
        >
          <span className="tabular w-24 shrink-0 font-mono text-xs text-muted-foreground">{fmtTime(e.at)}</span>
          <span className="w-20 shrink-0 font-mono text-xs uppercase text-muted-foreground">{e.kind}</span>
          <span className="min-w-0 flex-1 text-foreground">{e.message}</span>
          {e.actor && <span className="text-xs text-muted-foreground">{e.actor}</span>}
        </li>
      ))}
    </ol>
  );
}
