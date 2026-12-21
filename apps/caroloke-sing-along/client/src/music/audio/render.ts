/**
 * Offline renderer for audio evaluation. It uses the live player's own parts: the same Scheduler,
 * the same playVoice instruments, the same per-seat bus gains and the same master chain (room +
 * compressor + output gain), on an OfflineAudioContext. No substitute synthesizer.
 */
import type { Arrangement, Seat } from '../arrangement/arrange';
import type { PerformanceTimeline } from '../performance/timeline';
import { Scheduler, type Program, type ScheduledNote } from '../playback/scheduler';
import { buildMaster, playVoice, seedVoices, type VoiceKind, type VoiceShape } from './synth';
import type { Pcm } from '../../../../shared/audio/wav';

export interface SeatState {
  level: number;
  muted: boolean;
  solo: boolean;
  kind: VoiceKind;
}

export interface MixSnapshot {
  seats: Partial<Record<Seat, SeatState>>;
  guideLevel: number;
  clickLevel: number;
}

export type BusSeat = Seat | 'click';
export const BUS_SEATS: BusSeat[] = ['guide', 'piano', 'bass', 'glock', 'drum', 'click'];

export function seatAudible(seat: BusSeat, mix: MixSnapshot): boolean {
  if (seat === 'click') return true;
  const m = mix.seats[seat];
  if (!m || m.muted) return false;
  const anySolo = Object.values(mix.seats).some((x) => x?.solo);
  if (anySolo && !m.solo) return false;
  return seat === 'guide' ? mix.guideLevel > 0 : m.level > 0;
}

/** Bus gain for a seat: the single formula the live player and the renderer share. */
export function seatGain(seat: BusSeat, mix: MixSnapshot, balance?: Partial<Record<Seat, number>>): number {
  if (seat === 'click') return mix.clickLevel;
  if (!seatAudible(seat, mix)) return 0;
  const m = mix.seats[seat];
  const base = seat === 'guide' ? mix.guideLevel * 1.5 : (m?.level ?? 0) * 1.1;
  return base * (balance?.[seat] ?? 1);
}

/** The mix a freshly loaded song starts with (what the player uses before any slider moves). */
export function defaultMix(arrangement: Arrangement): MixSnapshot {
  const seats: Partial<Record<Seat, SeatState>> = {};
  for (const t of arrangement.tracks) seats[t.seat] = { level: t.level, muted: false, solo: false, kind: t.kind };
  return { seats, guideLevel: 0.75, clickLevel: 0.6 };
}

/** Expression hook: how one scheduled note is played. Null means exactly as scheduled. */
export interface Voicing {
  velocity: number;
  when: number;
  dur: number;
  shape?: VoiceShape;
}
export type Shaper = (note: ScheduledNote) => Voicing;

export interface Performer {
  shaper: Shaper | null;
  balance?: Partial<Record<Seat, number>>;
  /** Room send (null = the master chain's default). */
  wet?: number | null;
}

/** Plays one scheduled note: shared by live playback and offline renders. */
export function voiceNote(ctx: BaseAudioContext, bus: AudioNode, kind: VoiceKind, note: ScheduledNote, shaper: Shaper | null, now: number) {
  if (!shaper) return playVoice(ctx, bus, kind, note.midi, note.velocity, Math.max(note.when, now), note.dur);
  const v = shaper(note);
  return playVoice(ctx, bus, kind, note.midi, v.velocity, Math.max(v.when, now), v.dur, v.shape);
}

export type MixMode = 'full' | 'guide' | 'accompaniment';

export interface RenderInput {
  arrangement: Arrangement;
  timeline: PerformanceTimeline;
  mix: MixSnapshot;
  mode: MixMode;
  /** Song seconds at the written tempo. */
  from: number;
  to: number;
  speed: number;
  transpose: number;
  seed: number;
  tailSec: number;
  sampleRate: number;
  performer: Performer;
}

export interface RenderedNote {
  eventId: string;
  seat: BusSeat;
  kind: VoiceKind;
  midi: number;
  velocity: number;
  when: number;
  dur: number;
}

export interface RenderOutput {
  pcm: Pcm;
  notes: RenderedNote[];
  /** Audio seconds where the music (not the tail) ends. */
  musicEnd: number;
}

function beatSec(tl: PerformanceTimeline): number {
  const b0 = tl.beats[0];
  const b1 = tl.beats[1];
  if (b0 && b1) return b1.sec - b0.sec;
  return ((tl.beatQ.n / tl.beatQ.d) * 60) / (tl.tempo[0]?.qpm ?? 120);
}

export async function renderOffline(input: RenderInput): Promise<RenderOutput> {
  const { arrangement, timeline, mix, mode, from, to, speed } = input;
  const musicEnd = (to - from) / speed;
  const length = Math.ceil((musicEnd + input.tailSec) * input.sampleRate);
  const ctx = new OfflineAudioContext({ numberOfChannels: 2, length, sampleRate: input.sampleRate });
  seedVoices(ctx, input.seed);
  const master = buildMaster(ctx, true, input.performer.wet ?? undefined);
  const buses = new Map<BusSeat, GainNode>();
  for (const seat of BUS_SEATS) {
    const g = ctx.createGain();
    const live = seatGain(seat, mix, input.performer.balance);
    const keep = seat === 'click' ? false : mode === 'full' ? true : mode === 'guide' ? seat === 'guide' : seat !== 'guide';
    g.gain.value = keep ? live : 0;
    g.connect(master.input);
    buses.set(seat, g);
  }
  const program: Program = { segments: [{ start: from, end: to, countInBeats: 0, beatSec: beatSec(timeline), guide: true }], repeat: 1 };
  const scheduler = new Scheduler(
    arrangement.tracks.flatMap((t) => t.events),
    program,
    { speed, transpose: input.transpose }
  );
  scheduler.isGuideEnabled = () => seatAudible('guide', mix);
  scheduler.start(0);
  const notes: RenderedNote[] = [];
  for (const note of scheduler.tick(0, musicEnd + 1)) {
    const bus = buses.get(note.seat);
    if (!bus) continue;
    const kind: VoiceKind = note.seat === 'click' ? 'click' : (mix.seats[note.seat]?.kind ?? 'piano');
    voiceNote(ctx, bus, kind, note, input.performer.shaper, 0);
    const v = input.performer.shaper ? input.performer.shaper(note) : null;
    notes.push({ eventId: note.eventId, seat: note.seat, kind, midi: note.midi, velocity: v?.velocity ?? note.velocity, when: v?.when ?? note.when, dur: v?.dur ?? note.dur });
  }
  const buf = await ctx.startRendering();
  return { pcm: { sampleRate: buf.sampleRate, channels: [buf.getChannelData(0), buf.getChannelData(1)] }, notes, musicEnd };
}
