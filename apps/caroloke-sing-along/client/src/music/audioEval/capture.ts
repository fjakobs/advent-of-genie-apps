/**
 * Capture: renders a song through the real player graph (offline), measures timing against the
 * score, and prepares the immutable metadata the backend stores with the WAV.
 */
import type { LoadedSong } from '../load';
import { defaultMix, renderOffline, type MixMode, type MixSnapshot, type RenderedNote } from '../audio/render';
import { buildPerformer, sectionsOf } from '../performance/expression';
import { Scheduler } from '../playback/scheduler';
import { detectAttacks } from '../../../../shared/audio/measure';
import { canonical, EXACT, type PerformancePatch } from '../../../../shared/audio/performance';
import type { Pcm } from '../../../../shared/audio/wav';

export const RENDER_ENGINE_VERSION = 'caroloke-synth/2';
export const SAMPLE_RATE = 48_000;
export const TAIL_SEC = 1.5;

/** What the practice edition must always be (independent of any performance change). */
export const PRACTICE_EXPECT = { guideAttacks: 46, syllables: 46, quarterNotes: 36, musicalSec: 22.5, sectionStarts: [0, 7.5, 15] };

export interface Check {
  name: string;
  pass: boolean;
  detail: string;
}
export interface Fault {
  name: string;
  found: boolean;
  detail: string;
}

export interface RangeSpec {
  label: string;
  from: number;
  to: number;
}

export function resolveRange(song: LoadedSong, range: string): RangeSpec {
  const tl = song.timeline;
  if (range === 'full') return { label: 'full', from: 0, to: tl.durationSec };
  const sec = sectionsOf(tl).find((s) => s.label === range);
  if (!sec) throw new Error(`Unknown range "${range}". Use "full" or one of: ${sectionsOf(tl).map((s) => s.label).join(', ')}`);
  return { label: sec.label, from: sec.start, to: sec.end };
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

function sha(text: string): Promise<string> {
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then((b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join(''));
}

export const patchHash = (p: PerformancePatch) => sha(canonical(p)).then((h) => h.slice(0, 12));

/** Notes as written for a range (no performance layer): the schedule a patch must keep. */
function writtenSchedule(song: LoadedSong, range: RangeSpec, speed: number, mix: MixSnapshot) {
  const beatSec = (song.timeline.beats[1]?.sec ?? 0.625) - (song.timeline.beats[0]?.sec ?? 0);
  const s = new Scheduler(song.arrangement.tracks.flatMap((t) => t.events), { segments: [{ start: range.from, end: range.to, countInBeats: 0, beatSec, guide: true }], repeat: 1 }, { speed, transpose: 0 });
  s.isGuideEnabled = () => (mix.seats.guide ? !mix.seats.guide.muted : false);
  s.start(0);
  return s.tick(0, (range.to - range.from) / speed + 1);
}

/** 20 loops of the range: every pass must start exactly one span later (no drift). */
function driftCheck(song: LoadedSong, range: RangeSpec, speed: number): Check {
  const beatSec = (song.timeline.beats[1]?.sec ?? 0.625) - (song.timeline.beats[0]?.sec ?? 0);
  const span = (range.to - range.from) / speed;
  const s = new Scheduler(song.arrangement.tracks.flatMap((t) => t.events), { segments: [{ start: range.from, end: range.to, countInBeats: 0, beatSec, guide: true }], repeat: 20 }, { speed, transpose: 0 });
  s.start(0);
  const notes = s.tick(0, span * 20 + 1);
  const firstGuide = (pass: number) => notes.filter((n) => n.pass === pass && n.seat === 'guide').reduce((m, n) => Math.min(m, n.when), Infinity);
  const g0 = firstGuide(0);
  let worst = 0;
  for (let p = 1; p < 20; p++) worst = Math.max(worst, Math.abs(firstGuide(p) - g0 - p * span));
  return { name: '20-loop drift', pass: worst <= 0.001 && Number.isFinite(worst), detail: `worst drift ${r3(worst * 1000)} ms over 20 loops` };
}

export interface CaptureResult {
  pcm: Pcm;
  notes: RenderedNote[];
  musicEnd: number;
  sections: { label: string; start: number; end: number }[];
  checks: Check[];
  faults: Fault[];
  events: Record<string, unknown>;
  scheduleHash: string;
  instruments: string[];
  revision: string;
}

export async function captureSong(opts: {
  song: LoadedSong;
  songKey: string;
  range: RangeSpec;
  mode: MixMode;
  speed: number;
  seed: number;
  patch: PerformancePatch;
  mix?: MixSnapshot;
}): Promise<CaptureResult> {
  const { song, range, speed } = opts;
  const tl = song.timeline;
  const mix = opts.mix ?? defaultMix(song.arrangement);
  const performer = buildPerformer(song.arrangement, tl, opts.patch);
  const common = { arrangement: song.arrangement, timeline: tl, mix, from: range.from, to: range.to, speed, transpose: 0, seed: opts.seed, tailSec: TAIL_SEC, sampleRate: SAMPLE_RATE, performer };
  const out = await renderOffline({ ...common, mode: opts.mode });
  const guideOnly = opts.mode === 'guide' ? out : await renderOffline({ ...common, mode: 'guide' });

  const written = writtenSchedule(song, range, speed, mix);
  const scheduleKey = written.map((n) => `${n.eventId}|${n.midi}|${r3(n.songT)}`).sort().join(',');
  const scheduleHash = (await sha(scheduleKey)).slice(0, 16);
  const renderedKey = out.notes.map((n) => `${n.eventId}|${n.midi}`).sort().join(',');
  const writtenKey = written.filter((n) => opts.mode !== 'guide' || n.seat === 'guide').filter((n) => opts.mode !== 'accompaniment' || n.seat !== 'guide').map((n) => `${n.eventId}|${n.midi}`).sort().join(',');

  const guideNotes = guideOnly.notes.filter((n) => n.seat === 'guide').sort((a, b) => a.when - b.when);
  const guideEvents = new Map(song.arrangement.tracks.flatMap((t) => t.events).filter((e) => e.seat === 'guide').map((e) => [e.id, e]));
  const isPractice = song.isPractice && range.label === 'full';
  const checks: Check[] = [];
  const expectGuide = isPractice ? PRACTICE_EXPECT.guideAttacks : [...guideEvents.values()].filter((e) => e.t >= range.from - 1e-6 && e.t < range.to).length;
  checks.push({ name: 'guide attacks', pass: guideNotes.length === expectGuide, detail: `${guideNotes.length} of ${expectGuide}` });
  const lyrics = tl.lyrics.filter((l) => l.startSec >= range.from - 1e-6 && l.startSec < range.to);
  const expectSyl = isPractice ? PRACTICE_EXPECT.syllables : lyrics.length;
  checks.push({ name: 'syllables', pass: lyrics.length === expectSyl, detail: `${lyrics.length} of ${expectSyl}` });
  if (isPractice) {
    const q = tl.totalQ.n / tl.totalQ.d;
    checks.push({ name: 'quarter notes', pass: q === PRACTICE_EXPECT.quarterNotes, detail: `${q} of ${PRACTICE_EXPECT.quarterNotes}` });
  }
  const expectSec = (isPractice ? PRACTICE_EXPECT.musicalSec : range.to - range.from) / speed;
  checks.push({ name: 'musical time', pass: Math.abs(out.musicEnd - expectSec) < 0.0005, detail: `${out.musicEnd.toFixed(3)} s (expected ${expectSec.toFixed(3)} s at ${speed}×)` });
  const sections = sectionsOf(tl)
    .filter((s) => s.end > range.from && s.start < range.to)
    .map((s) => ({ label: s.label, start: r3((Math.max(s.start, range.from) - range.from) / speed), end: r3((Math.min(s.end, range.to) - range.from) / speed) }));
  if (isPractice) {
    const starts = sections.map((s) => s.start);
    const want = PRACTICE_EXPECT.sectionStarts.map((s) => r3(s / speed));
    checks.push({ name: 'phrase starts', pass: starts.length === want.length && starts.every((s, i) => Math.abs(s - (want[i] ?? -1)) < 0.0005), detail: `${starts.map((s) => s.toFixed(3)).join(', ')} s` });
  }
  // Analytic onset error: every guide note where the score puts it.
  let worstGuide = 0;
  for (const n of guideNotes) {
    const e = guideEvents.get(n.eventId);
    if (e) worstGuide = Math.max(worstGuide, Math.abs(n.when - (e.t - range.from) / speed));
  }
  checks.push({ name: 'guide onsets as written', pass: worstGuide <= 0.02, detail: `worst ${r3(worstGuide * 1000)} ms (tolerance 20 ms)` });
  // Measured from the guide-only render: an audible attack at each scheduled onset.
  const attacks = detectAttacks(guideOnly.pcm, guideNotes.map((n) => n.when), 20);
  checks.push({ name: 'guide attacks audible', pass: attacks.detected === attacks.expected, detail: `${attacks.detected}/${attacks.expected} detected, worst ${attacks.maxErrorMs} ms${attacks.missed.length ? `, missed at ${attacks.missed.join(', ')} s` : ''}` });
  // Lyric sync: each syllable's start vs the guide note that sounds it.
  const bySource = new Map<string, number>();
  for (const n of guideNotes) {
    const src = guideEvents.get(n.eventId)?.sourceEventId;
    if (src && !bySource.has(src)) bySource.set(src, n.when);
  }
  let worstLyric = 0;
  let unmatched = 0;
  for (const l of lyrics) {
    const when = l.soundEventIds.map((id) => bySource.get(id)).find((x) => x !== undefined);
    if (when === undefined) unmatched++;
    else worstLyric = Math.max(worstLyric, Math.abs(when - (l.startSec - range.from) / speed));
  }
  checks.push({ name: 'lyric sync', pass: worstLyric <= 0.05 && unmatched === 0, detail: `worst ${r3(worstLyric * 1000)} ms (tolerance 50 ms)${unmatched ? `, ${unmatched} unmatched` : ''}` });
  checks.push(driftCheck(song, range, speed));
  checks.push({ name: 'same notes as written', pass: renderedKey === writtenKey, detail: renderedKey === writtenKey ? `${out.notes.length} notes` : 'the rendered notes differ from the score' });

  // Event summary and implementation faults (for the proposal, never shown to the critic).
  const events: Record<string, unknown> = {};
  const faults: Fault[] = [];
  for (const t of song.arrangement.tracks) {
    const ns = out.notes.filter((n) => n.seat === t.seat);
    if (!ns.length) continue;
    const vel = ns.map((n) => n.velocity);
    const durs = ns.map((n) => n.dur);
    const vmin = Math.min(...vel);
    const vmax = Math.max(...vel);
    events[t.seat] = { instrument: t.kind, notes: ns.length, velocity: { min: vmin, max: vmax }, duration: { min: r3(Math.min(...durs)), max: r3(Math.max(...durs)) }, firstAt: r3(Math.min(...ns.map((n) => n.when))) };
    if (ns.length > 4) faults.push({ name: `${t.seat} velocity`, found: vmin === vmax, detail: vmin === vmax ? `all ${ns.length} notes at velocity ${vmin}` : `velocity ${vmin}–${vmax}` });
  }
  let repeats = 0;
  for (let i = 1; i < guideNotes.length; i++) if (guideNotes[i]?.midi === guideNotes[i - 1]?.midi) repeats++;
  events.guideRepeatedNotes = repeats;
  const exact = canonical(opts.patch) === canonical(EXACT);
  const performed = song.arrangement.perform && song.arrangement.perform.style !== 'as-written';
  faults.push({
    name: 'performance layer',
    found: exact && !performed,
    detail: performed
      ? `played from a ${song.arrangement.perform?.style} performance plan${exact ? '' : ' plus a tuning patch'}`
      : exact
        ? 'notes are played exactly as written: no phrasing, accents or articulation'
        : 'expression applied',
  });

  const instruments = song.arrangement.tracks.filter((t) => out.notes.some((n) => n.seat === t.seat)).map((t) => `${t.seat}:${mix.seats[t.seat]?.kind ?? t.kind}`);
  const revision = `${opts.songKey}@${scheduleHash}/${await patchHash(opts.patch)}`;
  return { pcm: out.pcm, notes: out.notes, musicEnd: out.musicEnd, sections, checks, faults, events, scheduleHash, instruments, revision };
}
