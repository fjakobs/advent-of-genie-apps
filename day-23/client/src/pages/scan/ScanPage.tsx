import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { ArrowDown, ArrowUp, Camera, Check, Crop, ImagePlus, RotateCw, ScanLine, Trash2, type LucideIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle, Button, Input, Label, Skeleton } from '@databricks/appkit-ui/react';
import { AdventHeader } from '@/components/AdventHeader';
import { StudioBanner } from '@/components/StudioBanner';
import { cn } from '@/lib/utils';
import { api, ApiError, type JobView } from '@/lib/api';
import { acceptScore } from '@/lib/accept';
import { CaptureProblem, imageToPage, isPdf, pdfToPages, releasePage, type DraftPage, type Rotation } from '@/lib/capture';
import { SAMPLES } from '@/lib/samples';
import type { Correction } from '@/music/score/types';
import { CropEditor } from './CropEditor';
import { takeDraft } from './draft';
import { rotatedUrl } from './pageImage';
import { ReadingProgress, type Trail } from './ReadingProgress';
import { Review, type PageView } from './Review';

const nextRotation = (r: Rotation): Rotation => (r === 0 ? 90 : r === 90 ? 180 : r === 180 ? 270 : 0);

async function filesToPages(files: File[], have: number): Promise<DraftPage[]> {
  const out: DraftPage[] = [];
  for (const f of files) {
    if (have + out.length >= 12) break;
    if (isPdf(f)) out.push(...(await pdfToPages(f, 12 - have - out.length)));
    else out.push(await imageToPage(f, `Page ${have + out.length + 1}`));
  }
  return out;
}

/** A song title from the first page's file name, unless it's a camera or scanner default. */
function fileTitle(pages: DraftPage[]): string | null {
  const raw = pages[0]?.label.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_]+/g, ' ').trim() ?? '';
  if (!raw || /^(img|image|photo|scan|page|dsc|pxl|screenshot|document|file)?[\s\-_.\d]*(page \d+)?$/i.test(raw)) return null;
  return /[a-zA-ZÀ-ÿ]{3}/.test(raw) ? raw.slice(0, 120) : null;
}

async function startReading(pages: DraftPage[], title: string | null): Promise<string> {
  const ups = [];
  for (const p of pages) ups.push({ uploadId: (await api.upload(p.blob)).uploadId, crop: p.crop, rotation: p.rotation });
  return (await api.startScan(ups, title)).jobId;
}

type Phase = 'prepare' | 'reading' | 'review';
interface Shown {
  url: string;
  width: number;
  height: number;
}

export function ScanPage() {
  const nav = useNavigate();
  const initial = takeDraft();
  const [pages, setPages] = useState<DraftPage[]>(initial?.pages ?? []);
  const [title, setTitle] = useState(initial?.title ?? '');
  const sample = SAMPLES.find((s) => s.id === initial?.sampleId) ?? null;
  const [sel, setSel] = useState(0);
  const [shown, setShown] = useState<Record<string, Shown>>({});
  const [phase, setPhase] = useState<Phase>('prepare');
  const [job, setJob] = useState<JobView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState(false);
  const [trail, setTrail] = useState<Trail>({});
  const [startedAt, setStartedAt] = useState(0);
  const [jobAt, setJobAt] = useState(0);
  const addRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const jobRef = useRef<string | null>(null);

  // Rotated previews (crop editing happens in rotated space, matching the server).
  useEffect(() => {
    let alive = true;
    for (const p of pages) {
      const k = `${p.key}:${p.rotation}`;
      if (shown[k]) continue;
      void rotatedUrl(p).then((s) => alive && setShown((x) => ({ ...x, [k]: s })));
    }
    return () => {
      alive = false;
    };
  }, [pages, shown]);

  // Poll the running job; a newer job id makes older responses irrelevant.
  useEffect(() => {
    if (phase !== 'reading' || !job) return;
    const id = job.id;
    const t = window.setInterval(() => {
      void api
        .job(id)
        .then((j) => {
          if (jobRef.current !== id) return;
          setJob(j);
          // The title written on the sheet fills the name field when the singer hasn't typed one.
          const readTitle = j.result?.title?.trim();
          if (readTitle) setTitle((t) => t.trim() || readTitle);
          setJobAt(Date.now());
          const step = j.step;
          if (step) setTrail((t) => ({ ...t, [step.stage]: { done: step.done, total: step.total, sec: j.stepSec ?? 0 } }));
          if (j.status === 'done') setPhase('review');
          if (j.status === 'failed' || j.status === 'cancelled') {
            setPhase('prepare');
            setError(j.error?.recapture?.length ? j.error.recapture.map((r) => `Page ${r.page + 1}: ${r.message}`).join(' ') : (j.error?.message ?? 'Reading stopped.'));
          }
        })
        .catch(() => undefined);
    }, 1200);
    return () => window.clearInterval(t);
  }, [phase, job]);

  const update = (i: number, patch: Partial<DraftPage>) => setPages((ps) => ps.map((p, k) => (k === i ? { ...p, ...patch } : p)));
  const current = pages[sel];
  const view = current ? shown[`${current.key}:${current.rotation}`] : undefined;

  const add = async (files: File[]) => {
    setError(null);
    try {
      const out = await filesToPages(files, pages.length);
      setPages((ps) => [...ps, ...out]);
      setSel(pages.length);
    } catch (e) {
      setError(e instanceof CaptureProblem ? e.message : 'That file couldn’t be opened.');
    }
  };

  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= pages.length) return;
    setPages((ps) => {
      const n = [...ps];
      const a = n[i];
      const b = n[j];
      if (!a || !b) return ps;
      n[i] = b;
      n[j] = a;
      return n;
    });
    setSel(j);
  };

  const remove = (i: number) => {
    const p = pages[i];
    if (p) releasePage(p);
    setPages((ps) => ps.filter((_, k) => k !== i));
    setSel((s) => Math.max(0, Math.min(s, pages.length - 2)));
  };

  const read = async () => {
    setError(null);
    setPhase('reading');
    const t0 = Date.now();
    setStartedAt(t0);
    setJobAt(t0);
    setTrail({});
    setJob({ id: '', status: 'running', message: 'Sending your pages', fraction: 0.02, error: null, result: null });
    const wanted = title.trim() || null;
    try {
      const jobId = await startReading(pages, wanted);
      jobRef.current = jobId;
      setJob({ id: jobId, status: 'running', message: 'Finding the lines of music', fraction: 0.05, step: null, stepSec: 0, error: null, result: null });
      setJobAt(Date.now());
      setTrail({ send: { done: 1, total: 1, sec: (Date.now() - t0) / 1000 } });
    } catch (e) {
      setPhase('prepare');
      setError(e instanceof ApiError ? e.message : 'Your pages couldn’t be sent. Check your connection and try again.');
    }
  };

  const cancel = async () => {
    const id = jobRef.current;
    jobRef.current = null;
    setPhase('prepare');
    setJob(null);
    if (id) await api.cancel(id).catch(() => undefined);
  };

  const accept = async (a: { musicxml: string; corrections: Correction[]; tempo: unknown; needsReview: number; tempoSuggested: boolean }) => {
    if (!job?.result) return;
    setAccepting(true);
    setError(null);
    const songTitle = title.trim() || job.result.title?.trim() || sample?.title || fileTitle(pages) || 'Untitled song';
    const passages = job.result.passages.map(({ alternatives: _a, ...p }) => p);
    const jobId = job.id;
    try {
      const { saveError } = await acceptScore({
        musicxml: a.musicxml,
        title: songTitle,
        kind: 'scan',
        jobId,
        passages,
        corrections: a.corrections,
        tempo: a.tempo,
        needsReview: a.needsReview,
        tempoSuggested: a.tempoSuggested,
      });
      if (saveError) console.warn('[caroloke] song not saved:', saveError);
      void nav('/sing');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'This reading couldn’t be opened on the stage.');
      setAccepting(false);
    }
  };

  const pageViews: PageView[] = pages.map((p) => {
    const s = shown[`${p.key}:${p.rotation}`];
    return { url: s?.url ?? p.url, width: s?.width ?? p.width, height: s?.height ?? p.height, crop: p.crop };
  });

  const fileInputs = (
    <>
      <input ref={camRef} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ''; void add(f); }} />
      <input ref={addRef} type="file" multiple accept="image/*,application/pdf,.pdf" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ''; void add(f); }} />
    </>
  );
  const full = pages.length >= 12;

  return (
    <div className="flex min-h-screen flex-col bg-oat">
      <AdventHeader />
      <StudioBanner
        title={TITLE[phase]}
        summary={SUMMARY[phase]}
        back={{ label: 'Songbook', to: '/' }}
      >
        <Steps phase={phase} />
      </StudioBanner>
      <main className="flex w-full max-w-[1320px] flex-1 flex-col gap-5 px-3 pb-16 pt-5 sm:px-5">
        {error && (
          <Alert variant="destructive" className="bg-snow">
            <AlertTitle>That didn’t work</AlertTitle>
            <AlertDescription>{error} Your current song is unchanged.</AlertDescription>
          </Alert>
        )}
        {fileInputs}

        {pages.length === 0 && phase === 'prepare' && (
          <section aria-label="Add pages" className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <SourceTile icon={Camera} title="Take a photo" body="Hold the page flat in good light." onClick={() => camRef.current?.click()} primary />
              <SourceTile icon={ImagePlus} title="Add files" body="Images or a PDF, up to 12 pages." onClick={() => addRef.current?.click()} />
            </div>
            <p className="text-sm text-ink-muted">Nothing is read until you press Read music.</p>
          </section>
        )}

        {pages.length > 0 && phase === 'prepare' && current && (
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
            <section aria-label="Page preview" className="flex min-w-0 flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-lg font-bold text-navy">
                  Page {sel + 1} <span className="font-normal text-ink-muted tabular-nums">of {pages.length}</span>
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" className="h-11 bg-snow" onClick={() => update(sel, { rotation: nextRotation(current.rotation), crop: null })}>
                    <RotateCw className="size-4" /> Rotate
                  </Button>
                  <Button
                    variant="outline"
                    aria-pressed={!!current.crop}
                    className={cn('h-11 bg-snow', current.crop && 'border-cta text-cta')}
                    onClick={() => update(sel, { crop: current.crop ? null : { x: 0.05, y: 0.05, w: 0.9, h: 0.9 } })}
                  >
                    <Crop className="size-4" /> {current.crop ? 'Use the whole page' : 'Crop a song out'}
                  </Button>
                </div>
              </div>
              <div className="rounded-lg border border-line bg-ivory p-3 sm:p-5">
                {view ? (
                  <div className="mx-auto w-full max-w-[640px]">
                    <CropEditor url={view.url} width={view.width} height={view.height} crop={current.crop} onChange={(c) => update(sel, { crop: c })} />
                  </div>
                ) : (
                  <Skeleton className="mx-auto aspect-[3/4] w-full max-w-[640px] rounded-lg" />
                )}
              </div>
              {current.crop && <p className="text-sm text-ink-muted">Only the area inside the gold frame is read. Drag it or its corners; arrow keys nudge it.</p>}
              {sample && (
                <p className="text-xs text-ink-muted">
                  {sample.credit} {sample.edition}.{' '}
                  <a href={sample.rightsUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                    Source and rights
                  </a>
                  {sample.crop && ' The frame proposes just this song — adjust it if needed.'}
                </p>
              )}
            </section>

            <aside className="flex flex-col gap-5 rounded-lg border border-line bg-snow p-4 lg:sticky lg:top-24">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="title" className="font-bold text-navy">
                  Song title <span className="font-normal text-ink-muted">(optional)</span>
                </Label>
                <Input id="title" className="h-11" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="We’ll read it from the page" />
              </div>
              <div className="flex flex-col gap-2">
                <p className="font-bold text-navy">
                  Pages <span className="font-normal text-ink-muted tabular-nums">{pages.length} of 12</span>
                </p>
                <ol className="flex flex-col gap-1.5">
                  {pages.map((p, i) => {
                    const s = shown[`${p.key}:${p.rotation}`];
                    const on = i === sel;
                    return (
                      <li key={p.key} className={cn('flex items-center gap-1 rounded-lg border p-1.5', on ? 'border-cta bg-ivory' : 'border-line bg-snow')}>
                        <button type="button" className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-md text-left focus-visible:outline-2 focus-visible:outline-cta" onClick={() => setSel(i)} aria-current={on}>
                          <img src={s?.url ?? p.url} alt="" className={cn('h-14 w-11 shrink-0 rounded border object-cover', on ? 'border-cta' : 'border-line')} />
                          <span className="flex min-w-0 flex-col">
                            <span className="truncate text-sm font-bold text-navy">Page {i + 1}</span>
                            <span className="text-xs text-ink-muted">{p.crop ? 'Cropped' : 'Whole page'}</span>
                          </span>
                        </button>
                        <Button size="icon" variant="ghost" className="size-11" aria-label={`Move page ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                          <ArrowUp className="size-4" />
                        </Button>
                        <Button size="icon" variant="ghost" className="size-11" aria-label={`Move page ${i + 1} down`} disabled={i === pages.length - 1} onClick={() => move(i, 1)}>
                          <ArrowDown className="size-4" />
                        </Button>
                        <Button size="icon" variant="ghost" className="size-11" aria-label={`Remove page ${i + 1}`} onClick={() => remove(i)}>
                          <Trash2 className="size-4" />
                        </Button>
                      </li>
                    );
                  })}
                </ol>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="outline" className="h-11" disabled={full} onClick={() => camRef.current?.click()}>
                    <Camera className="size-4" /> Photo
                  </Button>
                  <Button variant="outline" className="h-11" disabled={full} onClick={() => addRef.current?.click()}>
                    <ImagePlus className="size-4" /> Add page
                  </Button>
                </div>
              </div>
              <div className="flex flex-col gap-2 border-t border-line pt-4">
                <Button className="h-12 bg-cta text-base text-snow hover:bg-cta-hover" onClick={() => void read()}>
                  <ScanLine className="size-5" /> Read music
                </Button>
                <p className="text-xs text-ink-muted">Usually a minute or two. Your current song stays as it is until you open the new one.</p>
              </div>
            </aside>
          </div>
        )}

        {phase === 'reading' && job && <ReadingProgress job={job} trail={trail} pages={pageViews} startedAt={startedAt} jobAt={jobAt} onCancel={() => void cancel()} />}

        {phase === 'review' && job?.result && <Review job={job} pages={pageViews} onJob={setJob} onAccept={(a) => void accept(a)} accepting={accepting} />}
      </main>
    </div>
  );
}

const TITLE: Record<Phase, string> = { prepare: 'Read this scan', reading: 'Reading the music', review: 'Check the reading' };
const SUMMARY: Record<Phase, string> = {
  prepare: 'Rotate, reorder and crop your pages, then press Read music.',
  reading: 'Notes, words and speed are read from your pages. This takes a few minutes.',
  review: 'Listen to anything highlighted, then open it on the stage.',
};
const STEPS: { id: Phase; label: string }[] = [
  { id: 'prepare', label: 'Pages' },
  { id: 'reading', label: 'Read' },
  { id: 'review', label: 'Check' },
];

function Steps({ phase }: { phase: Phase }) {
  const at = STEPS.findIndex((s) => s.id === phase);
  return (
    <ol aria-label="Steps" className="flex gap-1.5">
      {STEPS.map((s, i) => (
        <li
          key={s.id}
          aria-current={i === at ? 'step' : undefined}
          className={cn(
            'flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-bold',
            i === at ? 'bg-cta text-snow' : i < at ? 'bg-snow text-navy' : 'border border-snow/40 bg-navy/85 text-snow'
          )}
        >
          {i < at ? <Check className="size-4" aria-label="Done" /> : <span className="tabular-nums">{i + 1}</span>}
          {s.label}
        </li>
      ))}
    </ol>
  );
}

function SourceTile({ icon: Icon, title, body, onClick, primary }: { icon: LucideIcon; title: string; body: string; onClick: () => void; primary?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex min-h-36 items-center gap-4 rounded-lg border-2 p-5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta',
        primary ? 'border-cta bg-snow hover:bg-ivory' : 'border-line bg-snow hover:border-navy/40'
      )}
    >
      <span className={cn('flex size-14 shrink-0 items-center justify-center rounded-full', primary ? 'bg-cta text-snow' : 'bg-oat text-navy')}>
        <Icon className="size-6" aria-hidden />
      </span>
      <span className="flex flex-col gap-1">
        <span className="text-lg font-bold text-navy">{title}</span>
        <span className="text-sm text-ink-muted">{body}</span>
      </span>
    </button>
  );
}
