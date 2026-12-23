import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { Button, Progress } from '@databricks/appkit-ui/react';
import type { JobView } from '@/lib/api';
import { formatTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { PageView } from './Review';

export type Stage = 'send' | 'find' | 'read' | 'check' | 'build';
/** Last known count and time spent per step, kept while a reading runs. */
export type Trail = Partial<Record<Stage, { done: number; total: number; sec: number }>>;

interface Props {
  job: JobView;
  trail: Trail;
  pages: PageView[];
  /** Local time (ms) the singer pressed Read music. */
  startedAt: number;
  /** Local time (ms) the latest job update arrived. */
  jobAt: number;
  onCancel: () => void;
}

const ORDER: Stage[] = ['send', 'find', 'read', 'check', 'build'];

const STEP: Record<Stage, { title: string; hint: string }> = {
  send: { title: 'Sending your pages', hint: 'Uploading the photos. This takes a few seconds.' },
  find: { title: 'Finding the lines of music', hint: 'Looking for each line of staves on the page. Usually under 10 seconds.' },
  read: {
    title: 'Reading notes and words',
    hint: 'Each line takes about a minute. The first line is read alone to learn the key and meter, then up to three are read at once.',
  },
  check: {
    title: 'Double-checking unsure passages',
    hint: 'A second reader looks again at anything the first one was unsure of, up to three passages at once. Printed music takes about a minute; handwriting gets a more careful check that can take 3–5 minutes.',
  },
  build: { title: 'Putting the song together', hint: 'Almost there.' },
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function stageOf(job: JobView): Stage {
  if (!job.id) return 'send';
  return job.step?.stage ?? 'find';
}

function doneSummary(stage: Stage, trail: Trail, skipped: boolean): string {
  const t = trail[stage];
  switch (stage) {
    case 'send':
      return 'Sent';
    case 'find':
      return trail.read ? `${plural(trail.read.total, 'line', 'lines')} found` : 'Done';
    case 'read':
      return t ? `${plural(t.total, 'line', 'lines')} read` : 'Done';
    case 'check':
      return skipped ? 'Nothing needed a second look' : t ? `${plural(t.total, 'passage', 'passages')} checked` : 'Done';
    case 'build':
      return 'Done';
  }
}

/** The reading screen: the page being read, a live step list and honest timings. */
export function ReadingProgress({ job, trail, pages, startedAt, jobAt, onCancel }: Props) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const active = stageOf(job);
  const at = ORDER.indexOf(active);
  const elapsed = (now - startedAt) / 1000;
  const onStep = active === 'send' ? elapsed : (job.stepSec ?? 0) + Math.max(0, now - jobAt) / 1000;
  const count = job.step && job.step.stage === active ? job.step : null;
  const percent = Math.round(job.fraction * 100);
  const page = pages[0];

  return (
    <section aria-labelledby="reading-title" className="grid items-start gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* The page, with the reading line sweeping the area that is read. */}
      <figure className="flex flex-col items-center gap-2 rounded-lg border border-line bg-navy p-4 sm:p-6">
        {page ? (
          <div className="relative inline-block overflow-hidden rounded-md shadow-lg">
            <img src={page.url} alt="The page being read" className="block max-h-[min(58vh,560px)] w-auto max-w-full" draggable={false} />
            <div
              aria-hidden
              className="absolute overflow-hidden outline outline-2 outline-gold"
              style={{
                left: `${(page.crop?.x ?? 0) * 100}%`,
                top: `${(page.crop?.y ?? 0) * 100}%`,
                width: `${(page.crop?.w ?? 1) * 100}%`,
                height: `${(page.crop?.h ?? 1) * 100}%`,
                boxShadow: page.crop ? '0 0 0 100vmax color-mix(in oklab, var(--color-navy) 55%, transparent)' : undefined,
              }}
            >
              <div className="scan-sweep" />
            </div>
          </div>
        ) : null}
        <figcaption className="text-sm text-snow/85">
          {pages.length > 1 ? `Page 1 of ${pages.length} shown · all pages are read` : page?.crop ? 'Only the framed part is read' : 'The whole page is read'}
        </figcaption>
      </figure>

      <div className="flex flex-col gap-5 rounded-lg border border-line bg-snow p-4 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-ink-muted">Elapsed</p>
            <p className="text-4xl font-bold leading-none text-navy tabular-nums sm:text-5xl">{formatTime(elapsed)}</p>
          </div>
          <Button variant="outline" className="h-11" onClick={onCancel}>
            Cancel reading
          </Button>
        </div>
        <div className="flex items-center gap-3">
          <Progress value={percent} className="h-2 flex-1" aria-label="Reading progress" />
          <span className="w-10 text-right text-sm text-ink-muted tabular-nums">{percent}%</span>
        </div>

        <h2 id="reading-title" className="sr-only">
          Reading steps
        </h2>
        <p aria-live="polite" className="sr-only">
          {job.message}
        </p>
        <ol className="flex flex-col">
          {ORDER.map((s, i) => {
            const state = i < at ? 'done' : i === at ? 'active' : 'waiting';
            const skipped = s === 'check' && state === 'done' && !trail.check;
            const last = i === ORDER.length - 1;
            return (
              <li key={s} aria-current={state === 'active' ? 'step' : undefined} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3">
                <div className="flex flex-col items-center">
                  <span
                    className={cn(
                      'flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold',
                      state === 'done' && 'bg-evergreen text-snow',
                      state === 'active' && 'step-pulse bg-cta text-snow',
                      state === 'waiting' && 'border-2 border-line text-ink-muted'
                    )}
                  >
                    {state === 'done' ? <Check className="size-4" aria-label="Done" /> : <span className="tabular-nums">{i + 1}</span>}
                  </span>
                  {!last && <span aria-hidden className={cn('w-0.5 flex-1', i < at ? 'bg-evergreen' : 'bg-line')} />}
                </div>
                <div className={cn('min-w-0', last ? 'pb-0' : 'pb-4')}>
                  <div className="flex min-h-8 flex-wrap items-baseline justify-between gap-x-3">
                    <p className={cn('font-bold', state === 'waiting' ? 'text-ink-muted' : 'text-navy', state === 'active' && 'text-lg')}>{STEP[s].title}</p>
                    {state === 'done' && (
                      <span className="text-sm text-ink-muted tabular-nums">
                        {doneSummary(s, trail, skipped)}
                        {trail[s] && trail[s].sec > 0 ? ` · ${formatTime(trail[s].sec)}` : ''}
                      </span>
                    )}
                    {state === 'active' && <span className="text-sm text-ink-muted tabular-nums">{formatTime(onStep)} on this step</span>}
                  </div>
                  {state === 'active' && (
                    <div className="mt-2 flex flex-col gap-2">
                      {count && count.total > 1 && (s === 'read' || s === 'check') && (
                        <div className="flex flex-col gap-1.5">
                          <div className="flex gap-1" aria-hidden>
                            {Array.from({ length: count.total }, (_, k) => (
                              <span key={k} className={cn('h-2 flex-1 rounded-full', k < count.done ? 'bg-evergreen' : 'bg-oat')} />
                            ))}
                          </div>
                          <p className="text-sm font-bold text-navy tabular-nums">
                            {count.done} of {plural(count.total, s === 'read' ? 'line' : 'passage', s === 'read' ? 'lines' : 'passages')} done
                          </p>
                        </div>
                      )}
                      <p className="text-sm text-ink-muted">{STEP[s].hint}</p>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
        <p className="border-t border-line pt-4 text-sm text-ink-muted">Keep this page open while it reads. Your current song stays as it is until you open the new one.</p>
      </div>
    </section>
  );
}
