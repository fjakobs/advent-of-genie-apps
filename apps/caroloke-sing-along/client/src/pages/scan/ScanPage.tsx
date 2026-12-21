import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ArrowDown, ArrowUp, Camera, Crop, ImagePlus, RotateCw, Trash2, X } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle, Button, Input, Label, Progress } from '@databricks/appkit-ui/react';
import { AdventHeader } from '@/components/AdventHeader';
import { cn } from '@/lib/utils';
import { api, ApiError, type JobView } from '@/lib/api';
import { acceptScore } from '@/lib/accept';
import { CaptureProblem, imageToPage, isPdf, pdfToPages, releasePage, type DraftPage, type Rotation } from '@/lib/capture';
import { SAMPLES } from '@/lib/samples';
import type { Correction } from '@/music/score/types';
import { CropEditor } from './CropEditor';
import { takeDraft } from './draft';
import { rotatedUrl } from './pageImage';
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
    setJob({ id: '', status: 'running', message: 'Sending your pages', fraction: 0.02, error: null, result: null });
    const wanted = title.trim() || null;
    try {
      const jobId = await startReading(pages, wanted);
      jobRef.current = jobId;
      setJob({ id: jobId, status: 'running', message: 'Looking at the page', fraction: 0.05, error: null, result: null });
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
    const songTitle = title.trim() || sample?.title || 'My scanned song';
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

  return (
    <div className="min-h-screen bg-oat">
      <AdventHeader />
      <main className="mx-auto flex max-w-[1100px] flex-col gap-6 px-4 pb-16 pt-6 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight text-navy">{phase === 'review' ? 'Check the reading' : 'Read this scan'}</h1>
            <p className="mt-1 text-sm text-ink-muted">
              {phase === 'review'
                ? 'Listen to anything highlighted, then open it on the stage.'
                : 'Rotate, reorder and crop your pages, then press Read music. Only the area inside the frame is read.'}
            </p>
          </div>
          <Button variant="ghost" asChild className="text-ink-muted">
            <Link to="/">
              <X className="size-4" /> Back
            </Link>
          </Button>
        </div>

        {error && (
          <Alert variant="destructive" className="bg-snow">
            <AlertTitle>That didn’t work</AlertTitle>
            <AlertDescription>{error} Your current song is unchanged.</AlertDescription>
          </Alert>
        )}

        {pages.length === 0 && phase === 'prepare' && (
          <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-line-strong bg-snow px-6 py-16 text-center">
            <p className="text-lg font-bold text-navy">No pages yet</p>
            <p className="text-sm text-ink-muted">Take a photo or add images or a PDF.</p>
            <div className="flex gap-2">
              <Button onClick={() => camRef.current?.click()} className="bg-cta text-snow hover:bg-cta-hover">
                <Camera className="size-4" /> Take a photo
              </Button>
              <Button variant="outline" onClick={() => addRef.current?.click()}>
                <ImagePlus className="size-4" /> Add files
              </Button>
            </div>
          </div>
        )}

        <input ref={camRef} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ''; void add(f); }} />
        <input ref={addRef} type="file" multiple accept="image/*,application/pdf,.pdf" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ''; void add(f); }} />

        {pages.length > 0 && phase === 'prepare' && current && (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
            <section aria-label="Page preview" className="flex flex-col gap-3">
              {view ? (
                <div className="mx-auto w-full max-w-[720px]">
                  <CropEditor url={view.url} width={view.width} height={view.height} crop={current.crop} onChange={(c) => update(sel, { crop: c })} />
                </div>
              ) : (
                <div className="aspect-[3/4] w-full animate-pulse rounded-xl bg-oat-medium" />
              )}
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="outline" size="sm" onClick={() => update(sel, { rotation: nextRotation(current.rotation), crop: null })}>
                  <RotateCw className="size-4" /> Rotate
                </Button>
                <Button variant="outline" size="sm" aria-pressed={!!current.crop} onClick={() => update(sel, { crop: current.crop ? null : { x: 0.05, y: 0.05, w: 0.9, h: 0.9 } })}>
                  <Crop className="size-4" /> {current.crop ? 'Use the whole page' : 'Crop a song out'}
                </Button>
              </div>
              {sample && (
                <p className="text-center text-xs text-ink-muted">
                  {sample.credit} {sample.edition}.{' '}
                  <a href={sample.rightsUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                    Source and rights
                  </a>
                  {sample.crop && ' The frame proposes just this song — adjust it if needed.'}
                </p>
              )}
            </section>

            <aside className="flex flex-col gap-4">
              <div className="flex flex-col gap-1">
                <Label htmlFor="title">Song title (optional)</Label>
                <Input id="title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="We’ll read it from the page" />
              </div>
              <div className="flex flex-col gap-2">
                <p className="text-sm font-semibold text-navy">
                  Pages <span className="font-normal text-ink-muted tabular-nums">({pages.length})</span>
                </p>
                <ol className="flex flex-col gap-2">
                  {pages.map((p, i) => {
                    const s = shown[`${p.key}:${p.rotation}`];
                    return (
                      <li key={p.key} className={cn('flex items-center gap-2 rounded-xl border bg-snow p-1.5', i === sel ? 'border-cta' : 'border-line')}>
                        <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => setSel(i)} aria-current={i === sel}>
                          <img src={s?.url ?? p.url} alt="" className="h-14 w-11 shrink-0 rounded object-cover" />
                          <span className="truncate text-sm font-semibold text-navy">Page {i + 1}</span>
                          {p.crop && <Crop className="size-3.5 shrink-0 text-ink-muted" aria-label="cropped" />}
                        </button>
                        <Button size="icon" variant="ghost" className="size-8" aria-label={`Move page ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                          <ArrowUp className="size-4" />
                        </Button>
                        <Button size="icon" variant="ghost" className="size-8" aria-label={`Move page ${i + 1} down`} disabled={i === pages.length - 1} onClick={() => move(i, 1)}>
                          <ArrowDown className="size-4" />
                        </Button>
                        <Button size="icon" variant="ghost" className="size-8" aria-label={`Remove page ${i + 1}`} onClick={() => remove(i)}>
                          <Trash2 className="size-4" />
                        </Button>
                      </li>
                    );
                  })}
                </ol>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" className="flex-1" disabled={pages.length >= 12} onClick={() => camRef.current?.click()}>
                    <Camera className="size-4" /> Photo
                  </Button>
                  <Button variant="outline" size="sm" className="flex-1" disabled={pages.length >= 12} onClick={() => addRef.current?.click()}>
                    <ImagePlus className="size-4" /> Add page
                  </Button>
                </div>
              </div>
              <Button size="lg" className="h-14 rounded-full bg-cta text-lg text-snow hover:bg-cta-hover" onClick={() => void read()}>
                Read music
              </Button>
            </aside>
          </div>
        )}

        {phase === 'reading' && job && (
          <section aria-live="polite" className="mx-auto flex w-full max-w-lg flex-col items-center gap-4 rounded-2xl border border-line bg-snow px-6 py-12 text-center">
            <p className="text-xl font-bold text-navy">{job.message}…</p>
            <Progress value={Math.round(job.fraction * 100)} className="w-full" aria-label="Reading progress" />
            <p className="text-sm text-ink-muted">This usually takes a minute or two. Your current song stays as it is until you accept the new one.</p>
            <Button variant="outline" onClick={() => void cancel()}>
              Cancel
            </Button>
          </section>
        )}

        {phase === 'review' && job?.result && <Review job={job} pages={pageViews} onJob={setJob} onAccept={(a) => void accept(a)} accepting={accepting} />}
      </main>
    </div>
  );
}
