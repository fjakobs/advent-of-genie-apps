/**
 * Deterministic music arithmetic for recognition: pitch parsing, durations in integer ticks,
 * per-voice validation and measure fingerprints. No model output is trusted until it passes here.
 */
import type { ReadEvent, ReadMeasure, SystemReading } from './schema';

/** Ticks per quarter note; divisible by 8 (32nds) and by 3, 5, 7 (tuplets). */
export const TPQ = 840;

const STEP_SEMIS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const TYPE_QUARTERS: Record<ReadEvent['type'], [number, number]> = {
  whole: [4, 1],
  half: [2, 1],
  quarter: [1, 1],
  eighth: [1, 2],
  '16th': [1, 4],
  '32nd': [1, 8],
};

export interface ParsedPitch {
  step: 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';
  alter: number;
  octave: number;
  midi: number;
}

const PITCH_RE = /^([A-Ga-g])(##|bb|#|b|n|x)?(-?\d)$/;

export function parsePitch(s: string): ParsedPitch | null {
  const m = PITCH_RE.exec(s.trim().replace('♯', '#').replace('♭', 'b').replace('♮', 'n'));
  if (!m || !m[1] || !m[3]) return null;
  const step = m[1].toUpperCase();
  if (step !== 'C' && step !== 'D' && step !== 'E' && step !== 'F' && step !== 'G' && step !== 'A' && step !== 'B') return null;
  const acc = m[2] ?? '';
  const alter = acc === '#' ? 1 : acc === '##' || acc === 'x' ? 2 : acc === 'b' ? -1 : acc === 'bb' ? -2 : 0;
  const octave = Number(m[3]);
  if (octave < 0 || octave > 8) return null;
  return { step, alter, octave, midi: (octave + 1) * 12 + (STEP_SEMIS[step] ?? 0) + alter };
}

export function eventTicks(e: ReadEvent): number {
  if (e.grace) return 0;
  const [n, d] = TYPE_QUARTERS[e.type];
  let ticks = (TPQ * n) / d;
  let part = ticks;
  for (let i = 0; i < e.dots; i++) {
    part /= 2;
    ticks += part;
  }
  if (e.tuplet) ticks = (ticks * e.tuplet.normal) / e.tuplet.actual;
  return Math.round(ticks);
}

export const nominalTicks = (t: { beats: number; beatType: number }) => Math.round((t.beats * 4 * TPQ) / t.beatType);

export type FlagReason =
  | 'duration'
  | 'bad_pitch'
  | 'missing_symbol'
  | 'unmatched_tie'
  | 'lyric_alignment'
  | 'uncertain'
  | 'handwriting_ambiguous'
  | 'omr_conflict'
  | 'overlap_conflict'
  | 'staff_missing'
  | 'cut_off';

export interface MeasureCheck {
  measure: number;
  reasons: FlagReason[];
}

/**
 * Validate one system. `time` and `key` are the context in force at the system's start.
 * Returns flags per measure index (within this system). A clean system returns [].
 */
export function validateSystem(
  r: SystemReading,
  ctx: { time: { beats: number; beatType: number }; isFirstSystem: boolean; isLastSystem: boolean; handwritten: boolean; hasLyrics: boolean; staffCount: number }
): MeasureCheck[] {
  const out: MeasureCheck[] = [];
  let time = r.time ?? ctx.time;
  const staves = new Set(r.staves.map((s) => s.staff));
  r.measures.forEach((m, mi) => {
    const reasons = new Set<FlagReason>();
    if (m.time) time = m.time;
    const nominal = nominalTicks(time);
    const isFirst = ctx.isFirstSystem && mi === 0;
    const isLast = ctx.isLastSystem && mi === r.measures.length - 1;
    const staffSeen = new Set<number>();
    for (const v of m.voices) {
      staffSeen.add(v.staff);
      const total = v.events.reduce((s, e) => s + eventTicks(e), 0);
      const short = total < nominal;
      const allowedShort = (m.pickup || isFirst || isLast || m.repeatEnd || m.endingNumber !== null) && total > 0;
      if (total > nominal || (short && !allowedShort) || total === 0) reasons.add('duration');
      for (const e of v.events) {
        if (!e.rest && e.pitches.length === 0) reasons.add('missing_symbol');
        if (!e.rest && e.pitches.some((p) => !parsePitch(p))) reasons.add('bad_pitch');
        if (e.rest && e.lyrics.length > 0) reasons.add('lyric_alignment');
        if (e.uncertain) reasons.add(ctx.handwritten ? 'handwriting_ambiguous' : 'uncertain');
      }
    }
    for (const s of staves) if (!staffSeen.has(s)) reasons.add('staff_missing');
    if (m.voices.length === 0) reasons.add('missing_symbol');
    if (reasons.size) out.push({ measure: mi, reasons: [...reasons] });
  });
  for (const t of unmatchedTies(r)) {
    const existing = out.find((c) => c.measure === t);
    if (existing) existing.reasons.push('unmatched_tie');
    else out.push({ measure: t, reasons: ['unmatched_tie'] });
  }
  if (ctx.hasLyrics) {
    for (const mi of lyricGaps(r)) {
      const existing = out.find((c) => c.measure === mi);
      if (existing) existing.reasons.push('lyric_alignment');
      else out.push({ measure: mi, reasons: ['lyric_alignment'] });
    }
  }
  return out.sort((a, b) => a.measure - b.measure);
}

/** Measures whose tie-start has no matching tie-stop on the same pitch in the next event of that voice. */
function unmatchedTies(r: SystemReading): number[] {
  const bad = new Set<number>();
  const streams = new Map<string, { mi: number; e: ReadEvent }[]>();
  r.measures.forEach((m, mi) =>
    m.voices.forEach((v) => {
      const key = `${v.staff}:${v.voice}`;
      const list = streams.get(key) ?? [];
      for (const e of v.events) if (!e.grace) list.push({ mi, e });
      streams.set(key, list);
    })
  );
  for (const list of streams.values()) {
    list.forEach((cur, i) => {
      if (!cur.e.tieStart) return;
      const next = list[i + 1];
      if (!next) return; // may continue into the next system
      const same = cur.e.pitches.some((p) => next.e.pitches.some((q) => parsePitch(p)?.midi === parsePitch(q)?.midi));
      if (!next.e.tieStop || !same) bad.add(cur.mi);
    });
  }
  return [...bad];
}

/** Melody-voice notes without a syllable surrounded by syllables (likely misaligned lyrics). */
function lyricGaps(r: SystemReading): number[] {
  const bad = new Set<number>();
  const melody: { mi: number; e: ReadEvent }[] = [];
  r.measures.forEach((m, mi) => {
    const v = m.voices.find((x) => x.staff === 1 && x.voice === 1) ?? m.voices[0];
    for (const e of v?.events ?? []) if (!e.rest && !e.grace) melody.push({ mi, e });
  });
  let inWord = false;
  melody.forEach(({ mi, e }, i) => {
    const v1 = e.lyrics.find((l) => l.verse === 1);
    const prev = melody[i - 1]?.e.lyrics.find((l) => l.verse === 1);
    const tiedFromPrev = e.tieStop;
    if (v1) {
      if ((v1.syllabic === 'middle' || v1.syllabic === 'end') && !inWord && prev) bad.add(mi);
      inWord = v1.syllabic === 'begin' || v1.syllabic === 'middle';
    } else if (inWord && !tiedFromPrev && !prev?.extend) {
      // a word was left hanging without a melisma line or tie
      bad.add(mi);
    }
  });
  return [...bad];
}

/** Content fingerprint for one measure: per staff, onset-ordered (ticks, sorted midi or R). */
export function measureFingerprint(m: ReadMeasure): string {
  const staves = new Map<number, string[]>();
  for (const v of [...m.voices].sort((a, b) => a.staff - b.staff || a.voice - b.voice)) {
    let t = 0;
    const cells: string[] = [];
    for (const e of v.events) {
      const d = eventTicks(e);
      const p = e.rest ? 'R' : e.pitches.map((x) => parsePitch(x)?.midi ?? '?').sort().join('+');
      cells.push(`${t}:${p}:${d}${e.grace ? 'g' : ''}`);
      t += d;
    }
    staves.set(v.staff, [...(staves.get(v.staff) ?? []), cells.join(',')]);
  }
  return [...staves.entries()].map(([s, vs]) => `${s}=${vs.sort().join('|')}`).join(';');
}

/** Pitch-only fingerprint (ignores rhythm), to tell pitch conflicts from rhythm conflicts. */
export function pitchFingerprint(m: ReadMeasure): string {
  return m.voices
    .map((v) => `${v.staff}:${v.events.filter((e) => !e.rest).map((e) => e.pitches.map((x) => parsePitch(x)?.midi ?? '?').sort().join('+')).join(',')}`)
    .sort()
    .join(';');
}

export function measureIsValid(m: ReadMeasure, time: { beats: number; beatType: number }, allowShort: boolean): boolean {
  const nominal = nominalTicks(m.time ?? time);
  return (
    m.voices.length > 0 &&
    m.voices.every((v) => {
      const total = v.events.reduce((s, e) => s + eventTicks(e), 0);
      return total === nominal || (allowShort && total > 0 && total < nominal);
    }) &&
    m.voices.every((v) => v.events.every((e) => e.rest || (e.pitches.length > 0 && e.pitches.every((p) => parsePitch(p)))))
  );
}

/** Words such as Andante map to an editable suggestion, never to a "printed" tempo. */
const TEMPO_WORDS: [RegExp, number][] = [
  [/largo|lento|langsam/i, 56],
  [/adagio/i, 66],
  [/andante|gehend/i, 76],
  [/moderato|m(?:a|ä|ae)(?:ss|ß|s)ig/i, 96],
  [/allegretto/i, 108],
  [/allegro|lebhaft|frisch/i, 126],
  [/presto|schnell/i, 160],
];

export function suggestTempoFromWord(text: string | null): number | null {
  if (!text) return null;
  for (const [re, q] of TEMPO_WORDS) if (re.test(text)) return q;
  return null;
}
