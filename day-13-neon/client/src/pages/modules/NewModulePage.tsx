import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Button, Input, Label, Spinner } from '@/components/ui';
import { ArrowLeft, Camera, Crop, ImagePlus, Plus, Trash2, X } from 'lucide-react';
import { z } from 'zod';
import { api, EntrySchema, type Entry } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Cropper, cropToDataUrl, type Rect } from '@/components/Cropper';
import { LanguageSelect } from '@/components/LanguageSelect';
import { CameraView } from '@/components/CameraView';
import { ErrorLine } from '@/components/bits';
import { EntryEditor } from './EntryEditor';

interface Page {
  id: string;
  original: string;
  rect: Rect;
  cropped: string;
}

/** The learning language of the last saved module, kept on this device. */
const LAST_SOURCE_KEY = 'lexi.lastSourceLang';

const FULL: Rect = { x: 0, y: 0, w: 1, h: 1 };
const INSET: Rect = { x: 0.04, y: 0.04, w: 0.92, h: 0.92 };

const StreamLine = z.discriminatedUnion('type', [
  z.object({ type: z.literal('progress'), entries: z.number() }),
  z.object({ type: z.literal('result'), data: z.lazy(() => ResultSchema) }),
  z.object({ type: z.literal('error'), error: z.string() }),
]);

const CreatedSchema = z.object({ id: z.string() });
const ResultSchema = z.object({ sourceLang: z.string().nullish(), targetLang: z.string().nullish(), title: z.string().nullish(), entries: z.array(EntrySchema) });
type ExtractResult = z.infer<typeof ResultSchema>;

/** Streams the extraction; progress lines keep the connection alive on long pages. */
async function runExtraction(body: unknown, onProgress: (n: number) => void): Promise<ExtractResult> {
  const res = await fetch('/api/extract', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok || !res.body) throw new Error(`extract ${res.status}`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let result: ExtractResult | null = null;
  let finished = false;
  while (!finished) {
    const chunk = await reader.read();
    finished = chunk.done;
    if (chunk.value) buf += decoder.decode(chunk.value, { stream: true });
    let i = buf.indexOf('\n');
    while (i >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      i = buf.indexOf('\n');
      if (!line.trim()) continue;
      const msg = StreamLine.safeParse(JSON.parse(line));
      if (!msg.success) continue;
      if (msg.data.type === 'progress') onProgress(msg.data.entries);
      else if (msg.data.type === 'error') throw new Error(msg.data.error);
      else result = msg.data.data;
    }
  }
  if (!result) throw new Error('no result');
  return result;
}

const UploadSchema = z.object({ id: z.string().uuid(), url: z.string().url() });
async function uploadPage(dataUrl: string): Promise<string> {
  const blob = await (await fetch(dataUrl)).blob();
  if (blob.size > 8 * 1024 * 1024) throw new Error('Page is too large (maximum 8 MiB)');
  const upload = await api.send('POST', '/api/uploads', { mime: blob.type, size: blob.size }, UploadSchema);
  const response = await fetch(upload.url, { method: 'PUT', headers: { 'Content-Type': blob.type }, body: blob });
  if (!response.ok) throw new Error('Image upload failed');
  await api.sendRaw('POST', `/api/uploads/${upload.id}/confirm`, {});
  return upload.id;
}
async function createModule(body: unknown, images: string[]): Promise<string> {
  const created = await api.send('POST', '/api/modules', body, CreatedSchema);
  for (const [i, dataUrl] of images.entries()) {
    const uploadId = await uploadPage(dataUrl);
    await api.sendRaw('POST', `/api/modules/${created.id}/images`, { uploadId, position: i });
  }
  return created.id;
}

export function NewModulePage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const cameraInput = useRef<HTMLInputElement | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const [pages, setPages] = useState<Page[]>([]);
  const [cropping, setCropping] = useState<{ id: string; rect: Rect; original: string; isNew: boolean } | null>(null);
  const [step, setStep] = useState<'pages' | 'extracting' | 'review'>('pages');
  const [found, setFound] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [sourceLang, setSourceLang] = useState(() => localStorage.getItem(LAST_SOURCE_KEY) ?? '');
  // Starts on Detect, like the learning language; reading the pages fills it in.
  const [targetLang, setTargetLang] = useState('');
  const [name, setName] = useState('');
  const [examDate, setExamDate] = useState('');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [saving, setSaving] = useState(false);
  const [queue, setQueue] = useState<string[]>([]);
  const [camera, setCamera] = useState(false);

  const openCropFor = (original: string, id: string, rect: Rect, isNew: boolean) => setCropping({ id, rect, original, isNew });

  const onFiles = (files: FileList | null) => {
    if (!files?.length) return;
    const urls = [...files].filter((f) => f.type.startsWith('image/')).map((f) => URL.createObjectURL(f));
    const [first, ...rest] = urls;
    if (!first) return;
    setQueue(rest);
    openCropFor(first, crypto.randomUUID(), INSET, true);
  };

  const applyCrop = async (rect: Rect) => {
    if (!cropping) return;
    const cropped = await cropToDataUrl(cropping.original, rect);
    const page: Page = { id: cropping.id, original: cropping.original, rect, cropped };
    setPages((ps) => (cropping.isNew ? [...ps, page] : ps.map((p) => (p.id === page.id ? page : p))));
    const [next, ...rest] = queue;
    setQueue(rest);
    if (next) openCropFor(next, crypto.randomUUID(), INSET, true);
    else setCropping(null);
  };

  const extract = () => {
    setStep('extracting');
    setFound(0);
    setError(null);
    Promise.all(pages.map((p) => uploadPage(p.cropped))).then((images) => runExtraction({ images, sourceLang: sourceLang || null, targetLang: targetLang || null }, setFound)).then(
      (data) => {
        if (!sourceLang && data.sourceLang) setSourceLang(data.sourceLang);
        if (!targetLang && data.targetLang) setTargetLang(data.targetLang);
        if (!name && data.title) setName(data.title);
        setEntries(data.entries);
        setStep('review');
      },
      (e: unknown) => {
        setError(e instanceof Error ? e.message : 'Error');
        setStep('pages');
      },
    );
  };

  const manual = () => {
    setEntries([{ term: '', translation: '' }]);
    setStep('review');
  };

  const valid = entries.filter((e) => e.term.trim() && e.translation.trim());
  const canSave = name.trim() && sourceLang && targetLang && valid.length > 0 && !saving;

  const save = () => {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    const body = { name: name.trim(), sourceLang, targetLang, examDate: examDate || null, entries: valid.map((e) => ({ ...e, term: e.term.trim(), translation: e.translation.trim() })) };
    createModule(body, pages.map((p) => p.cropped)).then(
      (id) => {
        localStorage.setItem(LAST_SOURCE_KEY, sourceLang);
        void navigate(`/modules/${id}`, { replace: true });
      },
      (e: unknown) => {
        setError(e instanceof Error ? e.message : 'Error');
        setSaving(false);
      },
    );
  };

  const hiddenInputs = (
    <>
      <input ref={cameraInput} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
      <input ref={fileInput} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
    </>
  );

  if (camera) {
    return (
      <>
        {hiddenInputs}
        <CameraView
          onCancel={() => setCamera(false)}
          onCapture={(url) => {
            setCamera(false);
            openCropFor(url, crypto.randomUUID(), INSET, true);
          }}
          onUnavailable={() => {
            fileInput.current?.click();
            setCamera(false);
          }}
        />
      </>
    );
  }

  if (cropping) {
    return (
      <CropStep
        key={cropping.id}
        src={cropping.original}
        initial={cropping.rect}
        onCancel={() => {
          setCropping(null);
          setQueue([]);
        }}
        onApply={(r) => void applyCrop(r)}
      />
    );
  }

  return (
    <div className="animate-rise">
      {hiddenInputs}
      <div className="flex items-center gap-2 pt-4 pb-2">
        <button
          type="button"
          onClick={() => (step === 'review' && pages.length ? setStep('pages') : void navigate(-1))}
          className="inline-flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label={t('back')}
        >
          <ArrowLeft className="h-6 w-6" aria-hidden />
        </button>
        <h1 className="text-xl font-bold tracking-[-0.01em]">{step === 'review' ? t('reviewTitle') : t('newModule')}</h1>
      </div>

      {step === 'pages' && (
        <div className="space-y-6 pt-2">
          {pages.length === 0 ? (
            <div className="rounded-2xl border-2 border-dashed border-input bg-card p-6">
              <div className="grid gap-3">
                <Button size="lg" className="h-14 rounded-xl text-base font-bold" onClick={() => setCamera(true)}>
                  <Camera className="h-5 w-5" aria-hidden /> {t('takePhoto')}
                </Button>
                <Button size="lg" variant="outline" className="h-14 rounded-xl text-base" onClick={() => fileInput.current?.click()}>
                  <ImagePlus className="h-5 w-5" aria-hidden /> {t('uploadImages')}
                </Button>
              </div>
            </div>
          ) : (
            <ul className="grid grid-cols-2 gap-3">
              {pages.map((p, i) => (
                <li key={p.id} className="relative overflow-hidden rounded-2xl border border-border bg-card shadow-card">
                  <img src={p.cropped} alt={`${t('pages')} ${i + 1}`} className="aspect-[4/5] w-full object-cover" />
                  <div className="flex items-center justify-between border-t border-border px-1">
                    <button type="button" onClick={() => openCropFor(p.original, p.id, p.rect, false)} className="inline-flex h-11 w-11 items-center justify-center text-muted-foreground hover:text-foreground" aria-label={t('recrop')}>
                      <Crop className="h-5 w-5" aria-hidden />
                    </button>
                    <span className="font-mono text-sm text-muted-foreground">{i + 1}</span>
                    <button type="button" onClick={() => setPages((ps) => ps.filter((x) => x.id !== p.id))} className="inline-flex h-11 w-11 items-center justify-center text-muted-foreground hover:text-destructive" aria-label={t('removeImage')}>
                      <Trash2 className="h-5 w-5" aria-hidden />
                    </button>
                  </div>
                </li>
              ))}
              <li>
                <div className="grid h-full min-h-40 grid-rows-2 gap-2">
                  <button type="button" onClick={() => setCamera(true)} className="flex flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-input bg-card text-sm font-semibold text-muted-foreground hover:text-foreground">
                    <Camera className="h-5 w-5" aria-hidden /> {t('takePhoto')}
                  </button>
                  <button type="button" onClick={() => fileInput.current?.click()} className="flex flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-input bg-card text-sm font-semibold text-muted-foreground hover:text-foreground">
                    <ImagePlus className="h-5 w-5" aria-hidden /> {t('addPage')}
                  </button>
                </div>
              </li>
            </ul>
          )}

          <div className="grid grid-cols-2 gap-3">
            <LanguageSelect id="src" label={t('learning')} value={sourceLang} onChange={setSourceLang} allowDetect />
            <LanguageSelect id="tgt" label={t('meaning')} value={targetLang} onChange={setTargetLang} allowDetect />
          </div>

          {error && <ErrorLine message={error} onRetry={pages.length ? extract : undefined} />}

          {pages.length > 0 && (
            <Button size="lg" className="h-14 w-full rounded-xl text-base font-bold" onClick={extract}>
              {t('extract')}
            </Button>
          )}
          <button type="button" onClick={manual} className="mx-auto block min-h-11 text-sm font-semibold text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
            {t('enterManually')}
          </button>
        </div>
      )}

      {step === 'extracting' && (
        <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-5 text-center" role="status" aria-live="polite">
          <div className="flex -space-x-6">
            {pages.slice(0, 3).map((p, i) => (
              <img key={p.id} src={p.cropped} alt="" className="h-28 w-22 rounded-xl border-2 border-card object-cover shadow-card" style={{ transform: `rotate(${(i - 1) * 6}deg)` }} />
            ))}
          </div>
          <Spinner className="h-6 w-6 text-lava" />
          <p className="text-lg font-semibold">{t('extracting')}</p>
          <p className="font-mono text-sm text-muted-foreground tabular">{found > 0 ? t('foundEntries', { n: found }) : '\u00a0'}</p>
        </div>
      )}

      {step === 'review' && (
        <div className="space-y-6 pt-2">
          <div>
            <Label htmlFor="mname" className="mb-1.5 block text-sm font-semibold">
              {t('moduleName')}
            </Label>
            <Input id="mname" value={name} onChange={(e) => setName(e.target.value)} className="h-12 text-base" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <LanguageSelect id="src2" label={t('learning')} value={sourceLang} onChange={setSourceLang} />
            <LanguageSelect id="tgt2" label={t('meaning')} value={targetLang} onChange={setTargetLang} />
          </div>
          <div>
            <Label htmlFor="exam" className="mb-1.5 block text-sm font-semibold">
              {t('examDate')}
            </Label>
            <div className="flex gap-2">
              <Input id="exam" type="date" value={examDate} onChange={(e) => setExamDate(e.target.value)} className="h-12 flex-1 text-base" />
              {examDate && (
                <Button variant="ghost" size="icon" className="h-12 w-12" onClick={() => setExamDate('')} aria-label={t('clear')}>
                  <X className="h-5 w-5" aria-hidden />
                </Button>
              )}
            </div>
          </div>

          <section>
            <h2 className="mb-2 flex items-baseline justify-between text-base font-bold">
              {t('words')} <span className="font-mono text-sm font-normal text-muted-foreground tabular">{valid.length}</span>
            </h2>
            <EntryEditor entries={entries} onChange={setEntries} sourceLang={sourceLang} targetLang={targetLang} />
            <Button variant="outline" className="mt-3 h-12 w-full" onClick={() => setEntries((es) => [...es, { term: '', translation: '' }])}>
              <Plus className="h-4 w-4" aria-hidden /> {t('addRow')}
            </Button>
          </section>

          {error && <ErrorLine message={error} />}
          <div className="sticky bottom-0 -mx-4 bg-background/95 px-4 pt-2 pb-4 backdrop-blur sm:-mx-6 sm:px-6">
            <Button size="lg" className="h-14 w-full rounded-xl text-base font-bold" disabled={!canSave} onClick={save}>
              {saving ? t('importing') : t('importWords', { n: valid.length })}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function CropStep({ src, initial, onApply, onCancel }: { src: string; initial: Rect; onApply: (r: Rect) => void; onCancel: () => void }) {
  const { t } = useI18n();
  const [rect, setRect] = useState<Rect>(initial);
  return (
    <div className="animate-rise">
      <div className="flex items-center gap-2 pt-4 pb-3">
        <button type="button" onClick={onCancel} className="inline-flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={t('cancel')}>
          <X className="h-6 w-6" aria-hidden />
        </button>
        <h1 className="text-xl font-bold tracking-[-0.01em]">{t('cropTitle')}</h1>
      </div>
      <Cropper src={src} rect={rect} onChange={setRect} alt={t('pages')} />
      <div className="mt-5 grid grid-cols-2 gap-3">
        <Button variant="outline" className="h-14 rounded-xl text-base" onClick={() => onApply(FULL)}>
          {t('wholeImage')}
        </Button>
        <Button className="h-14 rounded-xl text-base font-bold" onClick={() => onApply(rect)}>
          {t('useCrop')}
        </Button>
      </div>
    </div>
  );
}
