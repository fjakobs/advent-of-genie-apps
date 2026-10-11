import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Upload, Camera, Sparkles, Download, RefreshCw, Share2, RotateCcw, ImageIcon, ShieldCheck } from 'lucide-react';
import { Button, Spinner } from '@databricks/appkit-ui/react';
import { SCENES } from '@/lib/scenes';
import { TIERS, type TierId } from '@/lib/tiers';
import { fileToDownscaledDataUrl, LOADING_MESSAGES, sweaterFilename } from '@/lib/image';
import { generatePhoto, publishPhoto, downloadDataUrl, type GeneratedPhoto } from '@/lib/api';
import { CameraCapture } from '@/components/CameraCapture';
import { burstConfetti } from '@/components/Snowfall';
import { FairyLights } from '@/components/FairyLights';

type Phase = 'idle' | 'generating' | 'result';

export function BoothPage() {
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState<string | null>(null);
  const [scene, setScene] = useState('random');
  const [tier, setTier] = useState<TierId>('turbo');
  const [phase, setPhase] = useState<Phase>('idle');
  const [result, setResult] = useState<GeneratedPhoto | null>(null);
  const [published, setPublished] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState(LOADING_MESSAGES[0]);
  const [dragOver, setDragOver] = useState(false);

  // Rotate the playful loading messages while generating.
  useEffect(() => {
    if (phase !== 'generating') return;
    let i = 0;
    const id = setInterval(() => {
      i = (i + 1) % LOADING_MESSAGES.length;
      setLoadingMsg(LOADING_MESSAGES[i]);
    }, 2600);
    return () => clearInterval(id);
  }, [phase]);

  async function ingest(blob: Blob) {
    try {
      const dataUrl = await fileToDownscaledDataUrl(blob);
      setSource(dataUrl);
      setResult(null);
      setPublished(false);
      setPhase('idle');
      setError(null);
    } catch {
      toast.error('That image could not be read. Try another one.');
    }
  }

  function onFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) void ingest(file);
    e.target.value = '';
  }

  async function run() {
    if (!source) return;
    setPhase('generating');
    setError(null);
    setLoadingMsg(LOADING_MESSAGES[0]);
    try {
      const photo = await generatePhoto(scene, source, tier);
      setResult(photo);
      setPublished(false);
      setPhase('result');
      burstConfetti();
      toast.success('Your masterpiece is ready!', { description: 'Saved to My Photos automatically.' });
    } catch (err) {
      setPhase('idle');
      const msg = err instanceof Error ? err.message : 'Generation failed.';
      setError(msg);
      toast.error('The booth jammed', { description: msg });
    }
  }

  async function publish() {
    if (!result) return;
    setPublishing(true);
    try {
      await publishPhoto(result.id, true);
      setPublished(true);
      toast.success('Published to the Wall of Christmas Shame!');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not publish.');
    } finally {
      setPublishing(false);
    }
  }

  function startOver() {
    setSource(null);
    setResult(null);
    setPublished(false);
    setPhase('idle');
    setError(null);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] lg:gap-8">
      {/* -------- Controls -------- */}
      <div className="glass-panel rounded-[var(--radius)] p-5 sm:p-6 space-y-7">
        {/* Step 1 — photo */}
        <section>
          <StepLabel n={1} title="Add a photo" hint="Solo or group — everyone gets a sweater." />
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void ingest(file);
            }}
            className={[
              'mt-3 rounded-[var(--radius)] border-2 border-dashed p-5 text-center transition-colors',
              dragOver
                ? 'border-[var(--success)] bg-[var(--success)]/10'
                : 'border-[var(--panel-border-strong)] bg-white/5',
            ].join(' ')}
          >
            <ImageIcon className="mx-auto h-7 w-7 text-[var(--color-ivory)]/60" />
            <p className="mt-2 text-sm text-[var(--color-ivory)]/75">
              Drag &amp; drop, or choose how to add your photo
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-3">
              <Button variant="secondary" onClick={() => fileRef.current?.click()}>
                <Upload className="mr-2 h-4 w-4" /> Upload
              </Button>
              <Button variant="secondary" onClick={() => setCameraOpen(true)}>
                <Camera className="mr-2 h-4 w-4" /> Use camera
              </Button>
            </div>
            <p className="mt-3 text-xs text-[var(--color-ivory)]/45">JPG or PNG · faces work best</p>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onFileChange} />
          </div>
          <p className="mt-3 flex items-center gap-2 text-xs text-[var(--color-ivory)]/55">
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--success)]" />
            We keep faces recognizable — only the outfits go gloriously wrong.
          </p>
        </section>

        {/* Step 2 — scene */}
        <section>
          <StepLabel n={2} title="Pick a scene" hint="Where should the magic happen?" />
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {SCENES.map((s) => {
              const active = scene === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setScene(s.id)}
                  className={[
                    'group flex flex-col items-start gap-2 rounded-[var(--radius)] border p-3 text-left transition-all',
                    active
                      ? 'border-[var(--success)] bg-[var(--success)]/10 shadow-[0_0_18px_rgba(56,180,140,0.25)]'
                      : 'border-[var(--panel-border)] bg-white/5 hover:bg-white/10',
                  ].join(' ')}
                >
                  <span
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--color-navy)]"
                    style={{ background: s.gradient }}
                  >
                    <s.icon className="h-4 w-4" />
                  </span>
                  <span className="text-sm font-semibold leading-tight text-[var(--color-ivory)]">{s.label}</span>
                  <span className="text-[11px] leading-tight text-[var(--color-ivory)]/55">{s.blurb}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Step 3 — go */}
        <section>
          <StepLabel n={3} title="Make the magic" hint="Pick a render speed, then light up the booth." />
          <div className="mt-3 grid grid-cols-3 gap-2">
            {TIERS.map((t) => {
              const active = tier === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTier(t.id)}
                  disabled={phase === 'generating'}
                  aria-pressed={active}
                  className={[
                    'flex flex-col items-center gap-1 rounded-[var(--radius)] border px-2 py-2.5 text-center transition-all disabled:opacity-50',
                    active
                      ? 'border-[var(--color-gold)] bg-[var(--color-gold)]/10 shadow-[0_0_16px_rgba(232,184,90,0.25)]'
                      : 'border-[var(--panel-border)] bg-white/5 hover:bg-white/10',
                  ].join(' ')}
                >
                  <t.icon
                    className={`h-4 w-4 ${active ? 'text-[var(--color-gold)]' : 'text-[var(--color-ivory)]/70'}`}
                  />
                  <span className="text-xs font-semibold text-[var(--color-ivory)]">{t.label}</span>
                  <span className="text-[10px] leading-tight text-[var(--color-ivory)]/55">{t.hint}</span>
                </button>
              );
            })}
          </div>
          <Button
            onClick={() => void run()}
            disabled={!source || phase === 'generating'}
            className={`mt-3 h-14 w-full text-base font-bold tracking-tight ${
              source && phase !== 'generating' ? 'cta-twinkle' : 'gold-glow'
            }`}
          >
            {phase === 'generating' ? (
              <>
                <Spinner className="mr-2 h-5 w-5" /> Conjuring…
              </>
            ) : (
              <>🎅 Ho Ho Holy Sweater!</>
            )}
          </Button>
          {!source && (
            <p className="mt-2 text-center text-xs text-[var(--color-ivory)]/50">Add a photo to light up the booth.</p>
          )}
        </section>
      </div>

      {/* -------- Stage -------- */}
      <div className="glass-panel gold-glow rounded-[var(--radius)] p-4 sm:p-5">
        {/* Overhead fairy lights for the booth */}
        <div className="mb-3">
          <FairyLights count={18} />
        </div>
        <div className="stage-rim relative overflow-hidden rounded-[var(--radius)] border border-[var(--panel-border)] bg-black/40 aspect-[4/5]">
          <Stage phase={phase} source={source} result={result} loadingMsg={loadingMsg} error={error} />
        </div>

        {phase === 'result' && result ? (
          <div className="mt-4 flex flex-wrap gap-3">
            <Button onClick={() => downloadDataUrl(result.dataUrl, sweaterFilename(result.sceneLabel))}>
              <Download className="mr-2 h-4 w-4" /> Download
            </Button>
            <Button variant="secondary" onClick={() => void run()} disabled={phase !== 'result'}>
              <RefreshCw className="mr-2 h-4 w-4" /> Regenerate
            </Button>
            {published ? (
              <Button variant="ghost" disabled className="text-[var(--success)]">
                <Share2 className="mr-2 h-4 w-4" /> On the Wall
              </Button>
            ) : (
              <Button variant="secondary" onClick={() => void publish()} disabled={publishing}>
                {publishing ? <Spinner className="mr-2 h-4 w-4" /> : <Share2 className="mr-2 h-4 w-4" />}
                Publish to Gallery
              </Button>
            )}
            <Button variant="ghost" onClick={startOver}>
              <RotateCcw className="mr-2 h-4 w-4" /> Start over
            </Button>
            <button
              onClick={() => void navigate('/my-photos')}
              className="ml-auto self-center text-sm font-medium text-[var(--color-ivory)]/70 underline underline-offset-4 hover:text-[var(--color-ivory)]"
            >
              View My Photos →
            </button>
          </div>
        ) : null}
      </div>

      <CameraCapture open={cameraOpen} onOpenChange={setCameraOpen} onCapture={(b) => void ingest(b)} />
    </div>
  );
}

function StepLabel({ n, title, hint }: { n: number; title: string; hint?: string }) {
  return (
    <div className="flex items-baseline gap-3">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--color-lava)] text-xs font-bold text-[var(--color-navy)]">
        {n}
      </span>
      <div>
        <h2 className="text-lg font-bold text-[var(--color-ivory)]">{title}</h2>
        {hint ? <p className="text-xs text-[var(--color-ivory)]/55">{hint}</p> : null}
      </div>
    </div>
  );
}

function Stage({
  phase,
  source,
  result,
  loadingMsg,
  error,
}: {
  phase: Phase;
  source: string | null;
  result: GeneratedPhoto | null;
  loadingMsg: string;
  error: string | null;
}) {
  if (phase === 'result' && result) {
    return (
      <img
        src={result.dataUrl}
        alt={`Ugly sweater portrait — ${result.sceneLabel}`}
        className="reveal-pop h-full w-full object-cover"
      />
    );
  }

  if (phase === 'generating') {
    return (
      <div className="relative h-full w-full">
        {source ? (
          <img src={source} alt="Your photo" className="h-full w-full object-cover opacity-40 blur-[2px]" />
        ) : null}
        <div className="shimmer absolute inset-0" />
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/40 px-6 text-center">
          <Spinner className="h-8 w-8 text-[var(--color-gold)]" />
          <p className="text-base font-semibold text-[var(--color-ivory)]">{loadingMsg}</p>
          <p className="text-xs text-[var(--color-ivory)]/60">This takes 30–90 seconds. Worth every stitch.</p>
        </div>
      </div>
    );
  }

  if (source) {
    return (
      <div className="relative h-full w-full">
        <img src={source} alt="Your photo" className="h-full w-full object-cover" />
        <span className="absolute left-3 top-3 rounded-full bg-black/55 px-3 py-1 text-xs font-medium text-[var(--color-ivory)]">
          Ready for sweaters
        </span>
        {error ? (
          <div className="absolute bottom-0 left-0 right-0 bg-[var(--destructive)]/85 px-4 py-2 text-xs text-white">
            {error}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-6 text-center">
      <Sparkles className="h-9 w-9 text-[var(--color-gold)]" />
      <p className="text-lg font-bold text-[var(--color-ivory)]">The booth is warmed up</p>
      <p className="max-w-xs text-sm text-[var(--color-ivory)]/60">
        Add a photo and pick a scene — then hit the big red button for instant holiday chaos.
      </p>
    </div>
  );
}
