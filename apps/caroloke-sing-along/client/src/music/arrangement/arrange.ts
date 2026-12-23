/**
 * Picks a small complementary ensemble for a compiled timeline and produces arranged events
 * (score seconds at the written tempo). The guide carries the vocal line and nothing else
 * doubles it. Written accompaniment is kept as written ("Original"); melody-only scores get a
 * clearly marked generated backing that can be switched off.
 */
import { add, cmp, le, lt, mul, rat, sub, toNumber, type Rat } from '../core/rational';
import type { Score } from '../score/types';
import type { PerformancePlan, PerformStyle } from '../../../../shared/perform/plan';
import type { PerformanceTimeline, TempoSegment } from '../performance/timeline';

export type InstrumentKind =
  | 'guideFlute'
  | 'musicBox'
  | 'piano'
  /** Additive concert piano (AudioWorklet, audio/grand.ts). */
  | 'grand'
  | 'celesta'
  | 'bass'
  | 'cello'
  | 'glockenspiel'
  | 'tubularBells'
  | 'frameDrum'
  | 'sleighBells'
  // Compose-only voices (style arrangements).
  | 'organ'
  | 'guitar'
  | 'strings'
  | 'kit'
  // Live-band voices (K-pop, reggae, calypso, samba, waltz), all synthesized in audio/voices.ts.
  | 'sawPad'
  | 'danceBass'
  | 'glassPluck'
  | 'steelpan'
  | 'violins'
  | 'mutedGuitar'
  | 'cleanGuitar'
  | 'cavaquinho'
  | 'violas'
  | 'handPerc'
  // Orchestra voices (audio/orchestra.ts).
  | 'rhodes'
  | 'organChapel'
  | 'organCathedral'
  | 'organGrand'
  | 'accordion'
  | 'accordionBass'
  | 'harp'
  | 'nylonGuitar'
  | 'brushKit'
  | 'frenchHorn'
  | 'hornSection'
  | 'pizzViolin'
  | 'pizzViola'
  | 'pizzCello'
  | 'pizzBass'
  | 'pizzSection'
  | 'choirChamber'
  | 'choirChurch'
  | 'choirGrand'
  | 'chipLead'
  | 'chipSquare'
  | 'chipArp'
  | 'chipChime'
  | 'chipBass'
  | 'chipFlute'
  | 'chipDrums';

/** The five practice seats, plus three band seats only style arrangements fill. */
export type Seat = 'guide' | 'piano' | 'bass' | 'glock' | 'drum' | 'lead' | 'rhythm' | 'hand';
export const ALL_SEATS: readonly Seat[] = ['guide', 'piano', 'bass', 'glock', 'drum', 'lead', 'rhythm', 'hand'];

export const SEAT_NAMES: Record<Seat, string> = {
  guide: 'Guide',
  piano: 'Piano',
  bass: 'Bass',
  glock: 'Bells',
  drum: 'Drum',
  lead: 'Lead',
  rhythm: 'Rhythm',
  hand: 'Hand drums',
};

export const SEAT_SWAPS: Record<Seat, { kind: InstrumentKind; label: string }[]> = {
  guide: [
    { kind: 'guideFlute', label: 'Soft flute' },
    { kind: 'grand', label: 'Piano' },
    { kind: 'musicBox', label: 'Music box' },
    { kind: 'celesta', label: 'Celesta' },
    { kind: 'chipFlute', label: '8-bit flute' },
  ],
  piano: [
    { kind: 'piano', label: 'Warm piano' },
    { kind: 'grand', label: 'Concert piano' },
    { kind: 'celesta', label: 'Celesta' },
    { kind: 'organ', label: 'Organ' },
    { kind: 'guitar', label: 'Guitar' },
    { kind: 'sawPad', label: 'Saw synth' },
    { kind: 'rhodes', label: 'Electric piano' },
    { kind: 'organChapel', label: 'Chapel organ' },
    { kind: 'organCathedral', label: 'Cathedral organ' },
    { kind: 'organGrand', label: 'Grand organ' },
    { kind: 'accordion', label: 'Accordion' },
    { kind: 'harp', label: 'Harp' },
    { kind: 'nylonGuitar', label: 'Nylon guitar' },
    { kind: 'choirChamber', label: 'Chamber choir' },
    { kind: 'choirChurch', label: 'Church choir' },
    { kind: 'choirGrand', label: 'Grand choir' },
    { kind: 'chipSquare', label: '8-bit square' },
    { kind: 'chipArp', label: '8-bit arpeggio' },
  ],
  bass: [
    { kind: 'bass', label: 'Round bass' },
    { kind: 'cello', label: 'Cello' },
    { kind: 'danceBass', label: 'Synth bass' },
    { kind: 'pizzBass', label: 'Pizzicato bass' },
    { kind: 'pizzCello', label: 'Pizzicato cello' },
    { kind: 'accordionBass', label: 'Accordion bass' },
    { kind: 'chipBass', label: '8-bit bass' },
  ],
  glock: [
    { kind: 'glockenspiel', label: 'Glockenspiel' },
    { kind: 'tubularBells', label: 'Chimes' },
    { kind: 'strings', label: 'Strings' },
    { kind: 'celesta', label: 'Celesta' },
    { kind: 'harp', label: 'Harp' },
    { kind: 'frenchHorn', label: 'French horn' },
    { kind: 'hornSection', label: 'Horn section' },
    { kind: 'choirChamber', label: 'Chamber choir' },
    { kind: 'choirChurch', label: 'Church choir' },
    { kind: 'choirGrand', label: 'Grand choir' },
    { kind: 'chipChime', label: '8-bit chime' },
  ],
  drum: [
    { kind: 'frameDrum', label: 'Frame drum' },
    { kind: 'sleighBells', label: 'Sleigh bells' },
    { kind: 'kit', label: 'Drum kit' },
    { kind: 'brushKit', label: 'Brushed drums' },
    { kind: 'chipDrums', label: '8-bit drums' },
  ],
  lead: [
    { kind: 'glassPluck', label: 'Glass pluck' },
    { kind: 'steelpan', label: 'Steelpan' },
    { kind: 'violins', label: 'Violins' },
    { kind: 'frenchHorn', label: 'French horn' },
    { kind: 'hornSection', label: 'Horn section' },
    { kind: 'accordion', label: 'Accordion' },
    { kind: 'celesta', label: 'Celesta' },
    { kind: 'rhodes', label: 'Electric piano' },
    { kind: 'chipLead', label: '8-bit lead' },
    { kind: 'chipChime', label: '8-bit chime' },
  ],
  rhythm: [
    { kind: 'mutedGuitar', label: 'Muted guitar' },
    { kind: 'cleanGuitar', label: 'Clean guitar' },
    { kind: 'cavaquinho', label: 'Cavaquinho' },
    { kind: 'violas', label: 'Violas' },
    { kind: 'nylonGuitar', label: 'Nylon guitar' },
    { kind: 'harp', label: 'Harp' },
    { kind: 'pizzSection', label: 'Pizzicato strings' },
    { kind: 'pizzViolin', label: 'Pizzicato violin' },
    { kind: 'pizzViola', label: 'Pizzicato viola' },
    { kind: 'accordion', label: 'Accordion' },
    { kind: 'chipSquare', label: '8-bit square' },
    { kind: 'chipArp', label: '8-bit arpeggio' },
  ],
  hand: [{ kind: 'handPerc', label: 'Hand percussion' }],
};

export interface ArrangedEvent {
  id: string;
  seat: Seat;
  midi: number;
  percussion: boolean;
  /** Score seconds at the written tempo. */
  t: number;
  dur: number;
  velocity: number;
  /** Original sound event, when this comes from the written score. */
  sourceEventId?: string;
  /** Generated backing (not from the page). */
  generated: boolean;
  /** Written accompaniment note identical to a guide note; silent when the guide is off. */
  doublesGuide?: boolean;
  /** Playing technique for the voice (strum direction, mute, bowing, roll, echo…). */
  tech?: string;
  /** Tempo-synced echo delay in score seconds (lead notes marked 'echo'). */
  echo?: number;
}

export interface Track {
  seat: Seat;
  name: string;
  kind: InstrumentKind;
  generated: boolean;
  /** Default level 0–1. */
  level: number;
  events: ArrangedEvent[];
}

export interface Arrangement {
  scoreId: string;
  mode: 'original' | 'generated';
  /** True when the score carries only the melody and the backing was generated. */
  melodyOnly: boolean;
  chordsDerived: boolean;
  tracks: Track[];
  /** Chord labels in performance order (written or derived). */
  chordTrack: { t: number; end: number; rootPc: number; text: string }[];
  /** Form sections of a style arrangement (score seconds), for the stage and section jumps. */
  sections?: { name: string; start: number; end: number }[];
  /** Bass and chords duck briefly under each kick. */
  duck?: boolean;
  /** Style arrangement that made these tracks (drives the stage look). */
  style?: string;
  /** Room the performance is heard in (default: the band hall). */
  room?: 'hall' | 'studio';
  /** Melody-only songs: the performance style and plan these tracks were played from. */
  perform?: { style: PerformStyle; plan: PerformancePlan };
}

export function qToSec(tempo: TempoSegment[], q: Rat): number {
  let seg = tempo[0];
  for (const s of tempo) {
    if (le(s.start, q)) seg = s;
    else break;
  }
  if (!seg) return 0;
  return seg.startSec + (toNumber(sub(q, seg.start)) * 60) / seg.qpm;
}

function seatForPart(name: string, program: number | undefined, percussion: boolean): Seat {
  const n = name.toLowerCase();
  if (percussion || /drum|perc|timp|cymbal/.test(n)) return 'drum';
  if (/bass|cello|bassoon|tuba|contrabass/.test(n) || (program !== undefined && program >= 33 && program <= 40))
    return 'bass';
  if (/glock|bell|celest|xylo|vibra|marimba|chime/.test(n) || (program !== undefined && program >= 9 && program <= 15))
    return 'glock';
  return 'piano';
}

/** Lowest MIDI note >= lo with the given pitch class. */
function placePc(pc: number, lo: number): number {
  let m = lo;
  while (((m % 12) + 12) % 12 !== pc) m++;
  return m;
}

const MAJOR_DEGREES: { offset: number; quality: 'maj' | 'min'; pref: number; name: string }[] = [
  { offset: 0, quality: 'maj', pref: 5, name: '' },
  { offset: 7, quality: 'maj', pref: 4, name: '' },
  { offset: 5, quality: 'maj', pref: 3, name: '' },
  { offset: 9, quality: 'min', pref: 2, name: 'm' },
  { offset: 2, quality: 'min', pref: 1, name: 'm' },
];
const PC_NAMES_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

/** Simple diatonic harmonizer, one chord per bar, used only when no chord symbols are written. */
export function deriveChords(score: Score, tl: PerformanceTimeline): PerformanceTimeline['chords'] {
  const fifths = score.measures[0]?.keyFifths ?? 0;
  const tonic = (((fifths * 7) % 12) + 12) % 12;
  const melodyEvents = tl.events.filter((e) => e.partId === tl.melody.partId && e.voice === tl.melody.voice);
  const out: PerformanceTimeline['chords'] = [];
  tl.measures.forEach((m, k) => {
    const end = add(m.start, m.duration);
    const inBar = melodyEvents.filter((e) => le(m.start, e.start) && lt(e.start, end));
    if (inBar.length === 0) return;
    const isLast = k === tl.measures.length - 1;
    let best = MAJOR_DEGREES[0];
    let bestScore = -1;
    for (const deg of MAJOR_DEGREES) {
      const root = (tonic + deg.offset) % 12;
      const pcs = [root, (root + (deg.quality === 'maj' ? 4 : 3)) % 12, (root + 7) % 12];
      let s = 0;
      for (const e of inBar) {
        const w = toNumber(e.duration) * (cmp(e.start, m.start) === 0 ? 1.5 : 1);
        if (pcs.includes(e.midi % 12)) s += w;
        else s -= w * 0.6;
      }
      s += deg.pref * 0.01;
      if (isLast && deg.offset === 0) s += 100;
      if (s > bestScore) {
        bestScore = s;
        best = deg;
      }
    }
    if (!best) return;
    const root = (tonic + best.offset) % 12;
    const pcs = [root, (root + (best.quality === 'maj' ? 4 : 3)) % 12, (root + 7) % 12];
    const prev = out[out.length - 1];
    if (prev && prev.rootPc === root && prev.pcs[1] === pcs[1]) {
      prev.end = end;
      prev.endSec = qToSec(tl.tempo, end);
      return;
    }
    out.push({
      id: `derived-${k}`,
      harmonyId: `derived-${k}`,
      text: `${PC_NAMES_FLAT[root] ?? 'C'}${best.name}`,
      rootPc: root,
      bassPc: root,
      pcs,
      start: m.start,
      end,
      startSec: qToSec(tl.tempo, m.start),
      endSec: qToSec(tl.tempo, end),
    });
  });
  return out;
}

export function arrange(score: Score, tl: PerformanceTimeline): Arrangement {
  const melodyPart = score.parts.find((p) => p.id === tl.melody.partId);
  const guideEvents = tl.events.filter((e) => e.partId === tl.melody.partId && e.voice === tl.melody.voice);
  // Top note of each melody chord is the guide; the rest is accompaniment.
  const topAt = new Map<string, number>();
  for (const e of guideEvents) {
    const k = `${e.start.n}/${e.start.d}`;
    topAt.set(k, Math.max(topAt.get(k) ?? -1, e.midi));
  }
  const guideKeys = new Set(guideEvents.map((e) => `${e.start.n}/${e.start.d}|${e.midi}`));
  const tracks = new Map<Seat, Track>();
  const track = (seat: Seat, generated: boolean, level: number): Track => {
    let t = tracks.get(seat);
    if (!t) {
      t = { seat, name: SEAT_NAMES[seat], kind: SEAT_SWAPS[seat][0]?.kind ?? 'piano', generated, level, events: [] };
      tracks.set(seat, t);
    } else if (!generated) t.generated = false;
    return t;
  };
  const guide = track('guide', false, 0.8);

  let accompanimentCount = 0;
  for (const e of tl.events) {
    const isMelodyVoice = e.partId === tl.melody.partId && e.voice === tl.melody.voice;
    const isTop = isMelodyVoice && topAt.get(`${e.start.n}/${e.start.d}`) === e.midi;
    const base = {
      id: `a:${e.id}`,
      midi: e.midi,
      percussion: e.percussion,
      t: e.startSec,
      dur: Math.max(0.02, e.endSec - e.startSec),
      velocity: e.velocity,
      sourceEventId: e.id,
      generated: false,
    };
    if (isTop) {
      guide.events.push({ ...base, seat: 'guide' });
      continue;
    }
    accompanimentCount++;
    const part = score.parts.find((p) => p.id === e.partId) ?? melodyPart;
    const seat = seatForPart(part?.name ?? '', part?.midiProgram, e.percussion);
    const doublesGuide = guideKeys.has(`${e.start.n}/${e.start.d}|${e.midi}`);
    track(seat, false, seat === 'drum' ? 0.5 : 0.6).events.push({ ...base, seat, doublesGuide });
  }

  const melodyOnly = accompanimentCount === 0;
  let chords = tl.chords;
  let chordsDerived = false;
  if (melodyOnly && chords.length === 0) {
    chords = deriveChords(score, tl);
    chordsDerived = true;
  }
  if (melodyOnly) generateBacking(tl, chords, track);

  const order: Seat[] = ['piano', 'bass', 'glock', 'drum', 'guide'];
  const list = order.map((s) => tracks.get(s)).filter((t): t is Track => !!t && t.events.length > 0);
  for (const t of list) t.events.sort((a, b) => a.t - b.t || a.midi - b.midi);
  return {
    scoreId: score.id,
    mode: melodyOnly ? 'generated' : 'original',
    melodyOnly,
    chordsDerived,
    tracks: list,
    chordTrack: chords.map((c) => ({ t: c.startSec, end: c.endSec, rootPc: c.rootPc, text: c.text })),
  };
}

function generateBacking(
  tl: PerformanceTimeline,
  chords: PerformanceTimeline['chords'],
  track: (seat: Seat, generated: boolean, level: number) => Track
) {
  if (chords.length === 0) return;
  const piano = track('piano', true, 0.55);
  const bass = track('bass', true, 0.6);
  const glock = track('glock', true, 0.4);
  const drum = track('drum', true, 0.35);
  const chordAt = (q: Rat) => {
    let found: PerformanceTimeline['chords'][number] | undefined;
    for (const c of chords) if (le(c.start, q) && lt(q, c.end)) found = c;
    return found;
  };
  const beatQ = tl.beatQ;
  const perBar = tl.beatsPerBar;
  const melodyLow = tl.range.min;
  // Piano voicing sits below the tune; bass stays in its own register.
  const voicingTop = Math.min(melodyLow - 1, 67);
  let n = 0;
  for (const b of tl.beats) {
    const c = chordAt(b.q);
    const sec = b.sec;
    const beatSec = qToSec(tl.tempo, add(b.q, beatQ)) - sec;
    drum.events.push({
      id: `g:drum:${n++}`,
      seat: 'drum',
      midi: 0,
      percussion: true,
      t: sec,
      dur: 0.2,
      velocity: b.downbeat ? 64 : 30,
      generated: true,
    });
    if (!c) continue;
    if (b.downbeat) {
      const root = placePc(c.bassPc, 41);
      const barEnd = Math.max(beatSec, beatSec * (perBar === 3 ? 1 : 2));
      bass.events.push({
        id: `g:bass:${n++}`,
        seat: 'bass',
        midi: root,
        percussion: false,
        t: sec,
        dur: barEnd * 0.92,
        velocity: 84,
        generated: true,
      });
      if (perBar === 2 || perBar === 4) {
        // Fourth/half-bar: play the fifth for gentle motion.
        const fifthQ = add(b.q, mul(beatQ, rat(perBar / 2)));
        const c2 = chordAt(fifthQ);
        if (c2 && c2.id === c.id) {
          const fifth = placePc((c.rootPc + 7) % 12, 41);
          bass.events.push({
            id: `g:bass:${n++}`,
            seat: 'bass',
            midi: fifth > 52 ? fifth - 12 : fifth,
            percussion: false,
            t: qToSec(tl.tempo, fifthQ),
            dur: barEnd * 0.9,
            velocity: 74,
            generated: true,
          });
        }
      }
    }
    const pianoBeat = perBar === 3 ? !b.downbeat : b.number % 2 === 0 || perBar === 2;
    if (pianoBeat) {
      const tones = [...c.pcs.slice(0, 3)].map((pc) => placePc(pc, voicingTop - 12));
      const voicing = tones.map((m) => (m > voicingTop ? m - 12 : m)).sort((a, z) => a - z);
      for (const m of voicing) {
        piano.events.push({
          id: `g:pno:${n++}`,
          seat: 'piano',
          midi: m,
          percussion: false,
          t: sec,
          dur: beatSec * 0.85,
          velocity: 56,
          generated: true,
        });
      }
    }
  }
  // Occasional bells: a small arpeggio during long notes that end a line.
  for (const ph of tl.phrases) {
    const lastId = ph.lyricIds[ph.lyricIds.length - 1];
    const last = tl.lyrics.find((l) => l.id === lastId);
    if (!last) continue;
    const len = toNumber(sub(last.end, last.start));
    if (len < 1.5 && ph.index !== tl.phrases.length - 1) continue;
    const c = chordAt(last.start);
    if (!c) continue;
    const step = qToSec(tl.tempo, add(last.start, rat(1, 2))) - last.startSec;
    c.pcs.slice(0, 3).forEach((pc, k) => {
      glock.events.push({
        id: `g:glk:${n++}`,
        seat: 'glock',
        midi: placePc(pc, 79),
        percussion: false,
        t: last.startSec + step * (k + 1),
        dur: 1.2,
        velocity: 50 + k * 6,
        generated: true,
      });
    });
  }
}
