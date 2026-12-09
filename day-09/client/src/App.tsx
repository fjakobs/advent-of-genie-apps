import { useEffect, useRef, useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
  Skeleton,
  useAnalyticsQuery,
} from '@databricks/appkit-ui/react';
import { sql } from '@databricks/appkit-ui/js';
import { RotateCcw, Sparkles } from 'lucide-react';
import { AdventHeader } from '@/components/AdventHeader';
import { RecallAlert } from '@/components/RecallAlert';
import { PhaseTrack } from '@/components/PhaseTrack';
import { MatchResults, StepList } from '@/components/Investigation';
import { STEPS, type StepKey } from '@/lib/steps';
import { ImpactView } from '@/components/ImpactView';
import { IncidentLog, ResponsePlan } from '@/components/ResponsePlan';
import { api, type Incident } from '@/lib/api';

const APP_TITLE = "Santa's Toy Recall Emergency";
const DEFAULT_RECALL = 11068;

type StepState = { status: 'idle' | 'running' | 'done' | 'error'; detail?: string; ms?: number | null };
type Steps = Record<StepKey, StepState>;
const idleSteps = (): Steps => ({
  extract: { status: 'idle' },
  match: { status: 'idle' },
  impact: { status: 'idle' },
  plan: { status: 'idle' },
});

function stepsFromIncident(inc: Incident): Steps {
  const s = idleSteps();
  if (inc.extraction)
    s.extract = {
      status: 'done',
      ms: inc.extraction.meta?.latencyMs ?? null,
      detail: `${inc.extraction.search_terms.length} search terms extracted`,
    };
  if (inc.matches) {
    const c = inc.matches.products.filter((p) => p.verdict === 'confirmed').length;
    const p = inc.matches.products.filter((x) => x.verdict === 'potential').length;
    s.match = {
      status: 'done',
      ms: (inc.matches.meta?.latencyMs ?? 0) + inc.matches.sqlMs,
      detail: `${inc.matches.candidatesSearched} candidates · ${c} confirmed · ${p} need review`,
    };
  }
  if (inc.impact)
    s.impact = {
      status: 'done',
      ms: inc.impact.sqlMs ?? null,
      detail: `${inc.impact.totals.warehouses_affected} distribution centers · ${inc.impact.totals.in_transit_shipments} shipments in transit`,
    };
  if (inc.plan)
    s.plan = { status: 'done', ms: inc.plan.meta?.latencyMs ?? null, detail: `${inc.actions.length} actions proposed` };
  return s;
}

function phaseIndex(inc: Incident | null): number {
  if (!inc?.impact) return 0;
  if (inc.actions.length === 0) return 1;
  if (inc.actions.every((a) => a.status === 'completed')) return 4;
  if (inc.actions.some((a) => a.status !== 'proposed')) return 3;
  return 2;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');

type Attempt<T> = { ok: true; value: T } | { ok: false; error: string };
async function attempt<T>(p: Promise<T>): Promise<Attempt<T>> {
  try {
    return { ok: true, value: await p };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Something went wrong.' };
  }
}

interface StepOutcome {
  apply: (i: Incident) => Incident;
  state: StepState;
  scroll?: 'impact' | 'plan';
}

async function runStep(key: StepKey, recallId: number): Promise<StepOutcome> {
  const t0 = performance.now();
  if (key === 'extract') {
    const ex = await api.extract(recallId);
    return {
      apply: (i) => ({ ...i, extraction: ex }),
      state: {
        status: 'done',
        ms: ex.meta?.latencyMs ?? performance.now() - t0,
        detail: `${ex.search_terms.length} search terms extracted`,
      },
    };
  }
  if (key === 'match') {
    const m = await api.match(recallId);
    const c = m.products.filter((p) => p.verdict === 'confirmed').length;
    const p = m.products.filter((x) => x.verdict === 'potential').length;
    return {
      apply: (i) => ({ ...i, matches: m }),
      state: {
        status: 'done',
        ms: performance.now() - t0,
        detail: `${m.candidatesSearched} candidates · ${c} confirmed · ${p} need review`,
      },
    };
  }
  if (key === 'impact') {
    const im = await api.impact(recallId);
    const any = im.totals.confirmed_products + im.totals.potential_products > 0;
    return {
      apply: (i) => ({ ...i, impact: im }),
      state: {
        status: 'done',
        ms: performance.now() - t0,
        detail: `${im.totals.warehouses_affected} distribution centers · ${im.totals.in_transit_shipments} shipments in transit`,
      },
      scroll: any ? 'impact' : undefined,
    };
  }
  const inc = await api.plan(recallId);
  return {
    apply: () => inc,
    state: {
      status: 'done',
      ms: inc.plan?.meta?.latencyMs ?? performance.now() - t0,
      detail: `${inc.actions.length} actions proposed`,
    },
    scroll: 'plan',
  };
}

function Section({
  id,
  eyebrow,
  title,
  children,
  innerRef,
}: {
  id: string;
  eyebrow: string;
  title: string;
  children: React.ReactNode;
  innerRef?: React.Ref<HTMLElement>;
}) {
  return (
    <section ref={innerRef} aria-labelledby={id} className="reveal scroll-mt-24 space-y-5">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.08em] text-primary">{eyebrow}</p>
        <h3
          id={id}
          className="mt-1 text-2xl font-bold leading-8 tracking-[-0.02em] text-foreground sm:text-[28px] sm:leading-9"
        >
          {title}
        </h3>
      </div>
      {children}
    </section>
  );
}

export default function App() {
  const [recallId, setRecallId] = useState(DEFAULT_RECALL);
  const [incident, setIncident] = useState<Incident | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [steps, setSteps] = useState<Steps>(idleSteps);
  const [stepError, setStepError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState<'approve' | 'execute' | 'slack' | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [slackChannel, setSlackChannel] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);

  const investigationRef = useRef<HTMLElement>(null);
  const impactRef = useRef<HTMLElement>(null);
  const planRef = useRef<HTMLElement>(null);

  const recalls = useAnalyticsQuery('recalls_list', {});
  const detail = useAnalyticsQuery('recall_detail', { recall_id: sql.string(String(recallId)) });
  const recall = detail.data?.[0] ?? null;

  useEffect(() => {
    api
      .config()
      .then((c) => setSlackChannel(c.slackChannel))
      .catch(() => setSlackChannel(null));
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .incident(recallId)
      .then((inc) => {
        if (cancelled) return;
        setIncident(inc);
        setSteps(stepsFromIncident(inc));
      })
      .catch((e: unknown) => !cancelled && setLoadError(errText(e)));
    return () => {
      cancelled = true;
    };
  }, [recallId]);

  const scrollTo = (ref: React.RefObject<HTMLElement | null>) => {
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.setTimeout(() => ref.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' }), 120);
  };

  const selectRecall = (id: number) => {
    setIncident(null);
    setSteps(idleSteps());
    setLoadError(null);
    setStepError(null);
    setPlanError(null);
    setRecallId(id);
  };

  const setStep = (k: StepKey, v: StepState) => setSteps((s) => ({ ...s, [k]: v }));

  const investigate = async (from: StepKey = 'extract') => {
    if (!incident) return;
    setRunning(true);
    setStepError(null);
    const order = STEPS.map((s) => s.key);
    const startAt = order.indexOf(from);
    if (startAt === 0) {
      setSteps(idleSteps());
      setIncident({ ...incident, extraction: null, matches: null, impact: null, plan: null, actions: [] });
    }
    scrollTo(investigationRef);
    for (const key of order.slice(startAt)) {
      setStep(key, { status: 'running' });
      const r = await attempt(runStep(key, recallId));
      if (!r.ok) {
        setStep(key, { status: 'error' });
        setStepError(r.error);
        break;
      }
      setIncident((i) => (i ? r.value.apply(i) : i));
      setStep(key, r.value.state);
      if (r.value.scroll === 'impact') scrollTo(impactRef);
      if (r.value.scroll === 'plan') scrollTo(planRef);
    }
    setRunning(false);
    api
      .incident(recallId)
      .then((inc) => setIncident((prev) => (prev && prev.recallId === inc.recallId ? { ...inc } : prev)))
      .catch(() => undefined);
  };

  const act = async (kind: 'approve' | 'execute' | 'slack', fn: () => Promise<Incident>) => {
    setBusy(kind);
    setPlanError(null);
    const r = await attempt(fn());
    if (r.ok) setIncident(r.value);
    else setPlanError(r.error);
    setBusy(null);
  };

  const reset = async () => {
    setResetting(true);
    const r = await attempt(api.reset(recallId));
    if (r.ok) {
      setIncident(r.value);
      setSteps(idleSteps());
      setStepError(null);
      setPlanError(null);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else setLoadError(r.error);
    setResetting(false);
  };

  const phase = phaseIndex(incident);
  const contained = phase === 4;
  const completedKinds = new Set((incident?.actions ?? []).filter((a) => a.status === 'completed').map((a) => a.kind));
  const failedStep = STEPS.find((s) => steps[s.key].status === 'error')?.key;
  const started = STEPS.some((s) => steps[s.key].status !== 'idle');
  const nextStep = STEPS.find((s) => steps[s.key].status !== 'done')?.key;
  const curated = (recalls.data ?? []).filter((r) => r.scenario === 'curated');
  const others = (recalls.data ?? []).filter((r) => r.scenario !== 'curated');

  return (
    <div className="min-h-screen bg-background">
      <AdventHeader appTitle={APP_TITLE} />
      <div className="border-b border-border bg-gold-soft">
        <p className="mx-auto max-w-[1200px] px-4 py-2 text-xs leading-[18px] text-foreground sm:px-6 lg:px-8">
          <span className="font-bold">Fictional simulation.</span> Recall details are real U.S. CPSC records.
          Santa&apos;s catalog, inventory, shipments and distribution centers are made up. AI matches and plans are not
          official recall information.
        </p>
      </div>

      <main className="mx-auto max-w-[1200px] space-y-12 px-4 pb-20 pt-6 sm:px-6 sm:pt-10 lg:px-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl space-y-2">
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.08em] text-evergreen">
              <Sparkles className="h-3.5 w-3.5 text-gold-dark" aria-hidden="true" /> North Pole Product Safety Desk
            </p>
            <h1 className="text-[30px] font-bold leading-[38px] tracking-[-0.025em] text-foreground sm:text-4xl sm:leading-[44px]">
              {APP_TITLE}
            </h1>
            <p className="text-base leading-6 text-muted-foreground">
              A real toy recall just landed. Find out if Santa&apos;s workshop is affected, where the toys are, and what
              to do before they reach children.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-full space-y-1.5 sm:w-80">
              <label htmlFor="recall-select" className="text-sm font-semibold text-foreground">
                Recall scenario
              </label>
              <Select
                value={String(recallId)}
                onValueChange={(v) => selectRecall(Number(v))}
                disabled={running || busy !== null}
              >
                <SelectTrigger id="recall-select" className="h-11 w-full bg-card">
                  <SelectValue placeholder={recalls.loading ? 'Loading recalls…' : 'Choose a recall'} />
                </SelectTrigger>
                <SelectContent className="max-w-[min(90vw,480px)]">
                  {curated.length > 0 && (
                    <SelectGroup>
                      <SelectLabel>Affects Santa&apos;s catalog</SelectLabel>
                      {curated.map((r) => (
                        <SelectItem key={r.recall_id} value={String(r.recall_id)}>
                          <span className="truncate">
                            #{r.recall_number} · {r.title}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  )}
                  {others.length > 0 && (
                    <SelectGroup>
                      <SelectLabel>Other recent toy recalls</SelectLabel>
                      {others.map((r) => (
                        <SelectItem key={r.recall_id} value={String(r.recall_id)}>
                          <span className="truncate">
                            #{r.recall_number} · {r.title}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  )}
                </SelectContent>
              </Select>
            </div>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="outline"
                  className="h-11 bg-card"
                  disabled={running || resetting || busy !== null || !incident || (phase === 0 && !started)}
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Reset scenario
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Reset this recall scenario?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Clears the investigation, plan, approvals and incident log for this recall so you can run it again.
                    Messages already posted to Slack stay in Slack.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={() => void reset()}>Reset scenario</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <PhaseTrack current={phase} />
            <span
              role="status"
              className={`inline-flex h-8 items-center whitespace-nowrap rounded-full px-3 text-sm font-bold ${
                contained
                  ? 'bg-evergreen text-primary-foreground'
                  : phase >= 3
                    ? 'bg-gold-soft text-gold-dark'
                    : 'bg-primary-soft text-primary'
              }`}
            >
              {contained ? 'Incident contained' : phase >= 3 ? 'Containment in progress' : 'Emergency open'}
            </span>
          </div>
          <RecallAlert
            recall={recall}
            loading={detail.loading && !recall}
            error={detail.error ?? loadError}
            contained={contained}
            investigated={started || !!incident?.extraction}
            running={running || !incident}
            onInvestigate={() => void investigate('extract')}
          />
        </div>

        {(started || incident?.extraction) && (
          <Section
            id="sec-investigation"
            eyebrow="Step 1 · What happened"
            title="Is Santa's workshop affected?"
            innerRef={investigationRef}
          >
            <div className="rounded-2xl border border-border bg-card p-4 shadow-card sm:p-6">
              <StepList steps={steps} error={stepError} />
              {!failedStep && started && nextStep && !running && (
                <Button className="mt-4 h-11" onClick={() => void investigate(nextStep)}>
                  Continue investigation
                </Button>
              )}
              {failedStep && !running && (
                <Button variant="outline" className="mt-4 h-11" onClick={() => void investigate(failedStep)}>
                  Retry from this step
                </Button>
              )}
            </div>
            {incident?.extraction && <MatchResults extraction={incident.extraction} matches={incident.matches} />}
          </Section>
        )}

        {incident?.impact && (
          <Section
            id="sec-impact"
            eyebrow="Step 2 · What's affected"
            title="Where are the recalled toys?"
            innerRef={impactRef}
          >
            <ImpactView impact={incident.impact} completedKinds={completedKinds} />
          </Section>
        )}

        {(incident?.actions.length ?? 0) > 0 || steps.plan.status === 'running' ? (
          <Section
            id="sec-plan"
            eyebrow="Step 3 · What happens next"
            title="Emergency response plan"
            innerRef={planRef}
          >
            {incident && incident.actions.length > 0 ? (
              <ResponsePlan
                incident={incident}
                slackChannel={slackChannel}
                busy={busy}
                error={planError}
                onApprove={(ids) => void act('approve', () => api.approve(recallId, ids))}
                onExecute={() => void act('execute', () => api.execute(recallId))}
                onPublish={() => void act('slack', () => api.slack(recallId))}
              />
            ) : (
              <div className="space-y-3">
                <Skeleton className="h-6 w-2/3" />
                <Skeleton className="h-20 w-full rounded-2xl" />
                <Skeleton className="h-20 w-full rounded-2xl" />
              </div>
            )}
          </Section>
        ) : null}

        {incident && incident.events.length > 0 && (
          <section aria-labelledby="sec-log" className="space-y-3">
            <h3 id="sec-log" className="text-xl font-bold text-foreground">
              Incident log
            </h3>
            <div className="rounded-2xl border border-border bg-card px-4 py-2 shadow-card sm:px-6">
              <IncidentLog events={incident.events} />
            </div>
          </section>
        )}
      </main>

      <footer className="bg-navy">
        <p className="mx-auto max-w-[1200px] px-4 py-6 text-sm text-header-subtle sm:px-6 lg:px-8">
          Advent of Genie Apps · Built with Databricks
        </p>
      </footer>
    </div>
  );
}
