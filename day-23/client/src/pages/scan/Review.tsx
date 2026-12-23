import { useEffect, useRef, useState } from 'react';
import { Camera, Check, Play, RotateCcw, Square } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle, Badge, Button, Input, Label, Skeleton, Textarea } from '@databricks/appkit-ui/react';
import { api, type JobView, type PassageView } from '@/lib/api';
import { CaptureProblem, imageToPage } from '@/lib/capture';
import { loadSong, type LoadedSong } from '@/music/load';
import type { Correction } from '@/music/score/types';
import { getEngine } from '../caroloke/useCaroloke';
import { toPageBox } from './pageImage';

const REASON: Record<string, string> = {
  duration: 'the beats don’t add up',
  bad_pitch: 'a note couldn’t be placed',
  missing_symbol: 'a symbol may be missing',
  unmatched_tie: 'a tie doesn’t connect',
  lyric_alignment: 'words may sit under the wrong notes',
  uncertain: 'the first reading was unsure',
  handwriting_ambiguous: 'the handwriting is hard to read',
  omr_conflict: 'two readings disagree',
  overlap_conflict: 'overlapping photos disagree',
  staff_missing: 'a staff may be missing',
  cut_off: 'the music runs off the edge of the photo',
};

const enc = new TextEncoder();
const songCache = new Map<string, Promise<LoadedSong>>();
const compile = (xml: string) => {
  let p = songCache.get(xml);
  if (!p) {
    p = loadSong(enc.encode(xml), 'reading.musicxml');
    songCache.set(xml, p);
  }
  return p;
};

/** Sets the performance tempo (all <sound tempo>) to the singer's choice. */
export function withTempo(xml: string, qpm: number): string {
  return xml.replace(/(<sound\b[^>]*\btempo=")[\d.]+(")/g, `$1${qpm}$2`);
}

/** Seconds from one measure before a passage to one after it (first occurrence). */
function spanOf(s: LoadedSong, measures: number[]) {
  const first = Math.max(0, Math.min(...measures) - 1);
  const last = Math.max(...measures) + 1;
  const occ = s.timeline.measures;
  const start = occ.find((m) => m.measureIndex >= first)?.startSec ?? 0;
  const end = [...occ].reverse().find((m) => m.measureIndex <= last)?.endSec ?? s.timeline.durationSec;
  return { start, end };
}

function melodyOf(base: LoadedSong | null) {
  if (!base) return [];
  const { partId, voice } = base.timeline.melody;
  return (base.score.parts.find((p) => p.id === partId)?.notes ?? []).filter((n) => n.voice === voice && !n.isRest && !n.chordWithPrevious && !n.grace && !n.tieStop);
}

export interface PageView {
  url: string;
  width: number;
  height: number;
  crop: { x: number; y: number; w: number; h: number } | null;
}

interface Props {
  job: JobView;
  pages: PageView[];
  onJob: (j: JobView) => void;
  onAccept: (a: { musicxml: string; corrections: Correction[]; tempo: unknown; needsReview: number; tempoSuggested: boolean }) => void;
  accepting: boolean;
}

function SourceCrop({ page, box, label }: { page: PageView | undefined; box: PassageView['box']; label: string }) {
  if (!page) return null;
  const b = toPageBox(page.crop, box);
  const pad = 0.01;
  const x = Math.max(0, b.x - pad);
  const y = Math.max(0, b.y - pad);
  const w = Math.min(1 - x, b.w + 2 * pad);
  const h = Math.min(1 - y, b.h + 2 * pad);
  const ratio = (w * page.width) / (h * page.height);
  return (
    <div role="img" aria-label={label} className="w-full overflow-hidden rounded-lg border-2 border-lava/70 bg-snow" style={{ aspectRatio: `${ratio}` }}>
      <div
        className="size-full bg-no-repeat"
        style={{ backgroundImage: `url(${page.url})`, backgroundSize: `${100 / w}% ${100 / h}%`, backgroundPosition: `${w >= 1 ? 0 : (x / (1 - w)) * 100}% ${h >= 1 ? 0 : (y / (1 - h)) * 100}%` }}
      />
    </div>
  );
}

export function Review({ job, pages, onJob, onAccept, accepting }: Props) {
  const r = job.result;
  const engine = getEngine();
  const [base, setBase] = useState<LoadedSong | null>(null);
  const [baseError, setBaseError] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [qpm, setQpm] = useState(r?.tempo.qpm ?? 96);
  const [words, setWords] = useState('');
  const retakeRef = useRef<HTMLInputElement>(null);
  const retakeFor = useRef<string | null>(null);

  useEffect(() => {
    if (!r) return;
    let alive = true;
    compile(r.musicxml)
      .then((s) => alive && (setBase(s), setBaseError(null)))
      .catch((e: unknown) => alive && setBaseError(e instanceof Error ? e.message : 'The reading couldn’t be compiled.'));
    return () => {
      alive = false;
    };
  }, [r]);

  useEffect(() => () => engine.stop(), [engine]);

  const unresolved = r?.passages.filter((p) => p.status === 'unresolved') ?? [];
  const melodyNotes = melodyOf(base);

  if (!r) return null;

  const listen = async (key: string, xml: string, measures: number[]) => {
    if (playing === key) {
      engine.stop();
      setPlaying(null);
      return;
    }
    try {
      const s = await compile(withTempo(xml, qpm));
      const { start, end } = spanOf(s, measures);
      engine.load(s.arrangement);
      engine.play({ segments: [{ start, end: Math.max(end, start + 1), countInBeats: 0, beatSec: 0.5, guide: true }], repeat: 1 });
      setPlaying(key);
      window.setTimeout(() => setPlaying((p) => (p === key ? null : p)), (end - start) * 1000 + 400);
    } catch {
      setError('That version couldn’t be played.');
    }
  };

  const choose = async (p: PassageView, option: number) => {
    engine.stop();
    setPlaying(null);
    setBusy(p.id);
    setError(null);
    try {
      onJob(await api.choose(job.id, p.id, option));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That choice couldn’t be applied.');
    }
    setBusy(null);
  };

  const retry = async (p: PassageView, file: File | null) => {
    setBusy(p.id);
    setError(null);
    try {
      let uploadId: string | null = null;
      if (file) uploadId = (await api.upload((await imageToPage(file, 'Your new photo')).blob)).uploadId;
      onJob(await api.retry(job.id, p.id, uploadId));
    } catch (e) {
      setError(e instanceof CaptureProblem || e instanceof Error ? e.message : 'Reading again failed.');
    }
    setBusy(null);
  };

  const corrections = (): Correction[] => {
    const out: Correction[] = [];
    for (const [k, text] of Object.entries(edits)) {
      const [noteId, verse] = k.split('|');
      if (noteId && text.trim()) out.push({ version: out.length + 1, kind: 'lyric', noteId, verse: Number(verse) || 1, text: text.trim() });
    }
    if (!r.lyricsPresent && words.trim()) {
      const syl = words.trim().split(/\s+|(?<=-)/).map((s) => s.replace(/-$/, ''));
      melodyNotes.forEach((n, i) => {
        const t = syl[i];
        if (t) out.push({ version: out.length + 1, kind: 'lyric', noteId: n.id, verse: 1, text: t });
      });
    }
    return out;
  };

  const lyricRows = (p: PassageView) => {
    if (!base) return [];
    const set = new Set(p.measures);
    return base.score.parts.flatMap((pt) => pt.notes.filter((n) => set.has(n.measureIndex) && n.lyrics.length > 0)).flatMap((n) => n.lyrics.map((l) => ({ key: `${n.id}|${l.verse}`, text: l.text, verse: l.verse })));
  };

  const verifiedCount = r.passages.filter((p) => p.status !== 'unresolved').length;

  return (
    <div className="flex flex-col gap-6">
      <input
        ref={retakeRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          const p = r.passages.find((x) => x.id === retakeFor.current);
          if (f && p) void retry(p, f);
        }}
      />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {unresolved.length === 0 ? (
          <Badge className="bg-evergreen text-snow">Ready to sing</Badge>
        ) : (
          <Badge variant="outline" className="border-lava text-lava">
            {unresolved.length === 1 ? '1 passage to check' : `${unresolved.length} passages to check`}
          </Badge>
        )}
        {verifiedCount > 0 && <span className="text-ink-muted">{verifiedCount === 1 ? '1 passage was double-checked' : `${verifiedCount} passages were double-checked`}</span>}
        {r.passages.length === 0 && <span className="text-ink-muted">Every measure checked out.</span>}
      </div>

      {baseError && (
        <Alert variant="destructive" className="bg-snow">
          <AlertTitle>This reading can’t be played yet</AlertTitle>
          <AlertDescription>{baseError}</AlertDescription>
        </Alert>
      )}
      {error && (
        <Alert variant="destructive" className="bg-snow">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {r.recapture.length > 0 && (
        <Alert className="bg-snow">
          <AlertTitle>Some pages could use a better photo</AlertTitle>
          <AlertDescription>{r.recapture.map((x) => `Page ${x.page + 1}: ${x.message}`).join(' ')}</AlertDescription>
        </Alert>
      )}

      <section className="flex flex-wrap items-end gap-4 rounded-lg border border-line bg-snow p-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor="tempo">
            Speed{' '}
            {r.tempo.kind === 'suggested' ? (
              <Badge variant="outline" className="ml-1">
                Suggested
              </Badge>
            ) : (
              <span className="text-xs font-normal text-ink-muted">printed{r.tempo.text ? ` · ${r.tempo.text}` : ''}</span>
            )}
          </Label>
          <div className="flex items-center gap-2">
            <Input id="tempo" type="number" inputMode="numeric" min={30} max={240} value={qpm} onChange={(e) => setQpm(Math.min(240, Math.max(30, Number(e.target.value) || 30)))} className="h-11 w-24 tabular-nums" />
            <span className="text-sm text-ink-muted">beats per minute</span>
          </div>
        </div>
        {r.tempo.kind === 'suggested' && <p className="max-w-sm text-xs text-ink-muted">{r.tempo.text ? `The page says “${r.tempo.text}” but no number, so this is our suggestion.` : 'No speed is printed, so this is our suggestion.'} Change it if it feels wrong.</p>}
      </section>

      {!r.lyricsPresent && (
        <section className="flex flex-col gap-2 rounded-lg border border-line bg-snow p-4">
          <h3 className="font-bold text-navy">No words were found</h3>
          <p className="text-sm text-ink-muted">You can play it as an instrumental, or type the words here (use hyphens between syllables, like “Si-lent night”). They’ll be placed on the melody notes in order — check them on the stage.</p>
          <Textarea aria-label="Words for the melody" value={words} onChange={(e) => setWords(e.target.value)} rows={3} maxLength={4000} placeholder="Leave empty for an instrumental" />
          {words.trim() && base && (
            <p className="text-xs text-ink-muted">
              {words.trim().split(/\s+|(?<=-)/).length} syllables for {melodyNotes.length} melody notes
            </p>
          )}
        </section>
      )}

      {r.passages.length > 0 && (
        <section aria-labelledby="passages" className="flex flex-col gap-4">
          <h3 id="passages" className="text-xl font-bold text-navy">
            Passages we looked at twice
          </h3>
          {r.passages.map((p) => {
            const m1 = Math.min(...p.measures) + 1;
            const m2 = Math.max(...p.measures) + 1;
            const where = m1 === m2 ? `Measure ${m1}` : `Measures ${m1}–${m2}`;
            const rows = lyricRows(p);
            return (
              <article key={p.id} className="grid gap-4 rounded-lg border border-line bg-snow p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <div className="flex flex-col gap-2">
                  <SourceCrop page={pages[p.page]} box={p.box} label={`${where} on the page`} />
                  <p className="text-xs text-ink-muted">
                    {where} · page {p.page + 1}
                  </p>
                </div>
                <div className="flex min-w-0 flex-col gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {p.status === 'unresolved' ? (
                      <Badge variant="outline" className="border-lava text-lava">
                        Listen and choose
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="border-evergreen text-evergreen-dark">
                        <Check className="size-3" /> {p.status === 'corrected' ? 'Fixed' : 'Checked'}
                      </Badge>
                    )}
                    <span className="text-sm text-ink-muted">Why: {p.reasons.map((x) => REASON[x] ?? x).join(', ')}</span>
                  </div>
                  <p className="text-sm text-ink">{p.summary}</p>
                  <div className="flex flex-wrap gap-2">
                    {p.status === 'unresolved' && p.alternatives.length > 0 ? (
                      p.alternatives.map((a, i) => (
                        <div key={a.label} className="flex items-center gap-1 rounded-md border border-line bg-ivory p-1">
                          <Button variant="ghost" className="h-10" disabled={!base} onClick={() => void listen(`${p.id}:${i}`, a.musicxml, p.measures)}>
                            {playing === `${p.id}:${i}` ? <Square className="size-4" /> : <Play className="size-4" />} {a.label}
                          </Button>
                          <Button className="h-10 bg-evergreen text-snow hover:bg-evergreen-dark" disabled={busy === p.id} onClick={() => void choose(p, i)}>
                            Use this
                          </Button>
                        </div>
                      ))
                    ) : (
                      <Button variant="outline" className="h-11" disabled={!base} onClick={() => void listen(`${p.id}:base`, r.musicxml, p.measures)}>
                        {playing === `${p.id}:base` ? <Square className="size-4" /> : <Play className="size-4" />} Listen in context
                      </Button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="ghost" className="h-11" disabled={busy === p.id} onClick={() => void retry(p, null)}>
                      <RotateCcw className="size-4" /> {busy === p.id ? 'Reading again…' : 'Read it again'}
                    </Button>
                    <Button
                      variant="ghost"
                      className="h-11"
                      disabled={busy === p.id}
                      onClick={() => {
                        retakeFor.current = p.id;
                        retakeRef.current?.click();
                      }}
                    >
                      <Camera className="size-4" /> Retake just this strip
                    </Button>
                  </div>
                  {rows.length > 0 && (
                    <details className="text-sm">
                      <summary className="flex min-h-11 cursor-pointer items-center font-bold text-navy">Fix a word</summary>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {rows.map((w) => (
                          <Input
                            key={w.key}
                            aria-label={`Syllable “${w.text}”, verse ${w.verse}`}
                            className="h-10 w-24"
                            value={edits[w.key] ?? w.text}
                            maxLength={40}
                            onChange={(e) => setEdits((x) => ({ ...x, [w.key]: e.target.value === w.text ? '' : e.target.value }))}
                          />
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              </article>
            );
          })}
        </section>
      )}

      {!base && !baseError && <Skeleton className="h-12 w-full" />}

      <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-snow/95 p-3 shadow-lg backdrop-blur">
        <p className="text-sm text-ink-muted">{unresolved.length > 0 ? 'You can sing now and come back to the highlighted passages later.' : 'Your song is ready for the stage.'}</p>
        <Button
          className="h-12 bg-cta px-6 text-base text-snow hover:bg-cta-hover"
          disabled={!base || accepting}
          onClick={() => onAccept({ musicxml: withTempo(r.musicxml, qpm), corrections: corrections(), tempo: { ...r.tempo, qpm }, needsReview: unresolved.length, tempoSuggested: r.tempo.kind === 'suggested' })}
        >
          {accepting ? 'Opening the stage…' : unresolved.length > 0 ? 'Sing it anyway' : 'Open in Sing Along'}
        </Button>
      </div>
    </div>
  );
}
