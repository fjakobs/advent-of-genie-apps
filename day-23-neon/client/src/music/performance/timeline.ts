/**
 * Compiles a written Score into a performance timeline: repeats, endings and jumps resolved
 * (with a hard traversal bound), tempo map applied, ties merged into single sounds, lyric
 * syllables spanning every note they cover, and phrases (sung lines) with stable IDs.
 * Timing here is at the written tempo; speed and key are playback controls applied later.
 */
import { add, cmp, le, lt, mul, rat, sub, toNumber, ZERO, type Rat } from '../core/rational';
import type { Harmony, MeasureInfo, Score, Syllabic, WrittenNote } from '../score/types';

export const MAX_MEASURE_VISITS = 10_000;

export interface MeasureOccurrence {
  occ: number;
  measureIndex: number;
  /** Repeat pass number (1-based) inside the current repeated section. */
  pass: number;
  start: Rat;
  duration: Rat;
  startSec: number;
  endSec: number;
}

export interface NoteOccurrence {
  /** `${noteId}@${occ}` — a performed occurrence pointing back to the written note. */
  id: string;
  noteId: string;
  partId: string;
  voice: string;
  occ: number;
  pass: number;
  start: Rat;
  duration: Rat;
  soundEventId?: string;
}

export interface SoundEvent {
  id: string;
  partId: string;
  voice: string;
  staff: number;
  midi: number;
  percussion: boolean;
  start: Rat;
  /** Sounding length (ties merged). */
  duration: Rat;
  startSec: number;
  endSec: number;
  velocity: number;
  noteOccurrenceIds: string[];
  writtenNoteIds: string[];
}

export interface LyricOccurrence {
  id: string;
  /** Written lyric: `${noteId}:v${verse}`. */
  lyricId: string;
  verse: number;
  text: string;
  syllabic: Syllabic;
  /** Every written note the syllable spans. */
  noteIds: string[];
  noteOccurrenceIds: string[];
  soundEventIds: string[];
  start: Rat;
  end: Rat;
  startSec: number;
  endSec: number;
  lineId: string;
}

export interface Phrase {
  /** Shared by audio, the lyric view and arrangements. */
  id: string;
  index: number;
  text: string;
  lyricIds: string[];
  start: Rat;
  end: Rat;
  startSec: number;
  endSec: number;
  minMidi: number;
  maxMidi: number;
  firstMidi: number;
}

export interface ChordOccurrence {
  id: string;
  harmonyId: string;
  text: string;
  rootPc: number;
  bassPc: number;
  /** Chord tones as pitch classes relative to C, root first. */
  pcs: number[];
  start: Rat;
  end: Rat;
  startSec: number;
  endSec: number;
}

export interface Beat {
  q: Rat;
  sec: number;
  /** 1-based position in the bar. */
  number: number;
  downbeat: boolean;
  occ: number;
}

export interface TempoSegment {
  start: Rat;
  qpm: number;
  startSec: number;
}

export interface PerformanceTimeline {
  scoreId: string;
  melody: { lineId: string; partId: string; voice: string };
  measures: MeasureOccurrence[];
  notes: NoteOccurrence[];
  events: SoundEvent[];
  lyrics: LyricOccurrence[];
  phrases: Phrase[];
  chords: ChordOccurrence[];
  beats: Beat[];
  tempo: TempoSegment[];
  totalQ: Rat;
  durationSec: number;
  beatsPerBar: number;
  beatQ: Rat;
  /** Beats in a pickup measure (0 when the score starts on a downbeat). */
  pickupBeats: number;
  range: { min: number; max: number };
  warnings: string[];
}

const STEP_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const KIND_INTERVALS: Record<string, number[]> = {
  major: [0, 4, 7],
  minor: [0, 3, 7],
  dominant: [0, 4, 7, 10],
  'major-seventh': [0, 4, 7, 11],
  'minor-seventh': [0, 3, 7, 10],
  diminished: [0, 3, 6],
  augmented: [0, 4, 8],
  'suspended-fourth': [0, 5, 7],
  'suspended-second': [0, 2, 7],
  'half-diminished': [0, 3, 6, 10],
  'diminished-seventh': [0, 3, 6, 9],
  'major-sixth': [0, 4, 7, 9],
  'minor-sixth': [0, 3, 7, 9],
  power: [0, 7],
};

export function harmonyPcs(h: Harmony): { root: number; bass: number; pcs: number[] } {
  const root = ((((STEP_PC[h.root.step] ?? 0) + h.root.alter) % 12) + 12) % 12;
  const bass = h.bass ? ((((STEP_PC[h.bass.step] ?? 0) + h.bass.alter) % 12) + 12) % 12 : root;
  const iv = KIND_INTERVALS[h.kind] ?? KIND_INTERVALS.major ?? [0, 4, 7];
  return { root, bass, pcs: iv.map((i) => (root + i) % 12) };
}

/** Measure order after repeats, endings and D.C./D.S./Fine/Coda, bounded. */
export function expandMeasureOrder(
  measures: MeasureInfo[],
  maxVisits = MAX_MEASURE_VISITS
): { index: number; pass: number }[] {
  const order: { index: number; pass: number }[] = [];
  const bound = Math.min(maxVisits, Math.max(64, measures.length * 32));
  const jumps = new Map<number, number>();
  let repeatStart = 0;
  let pass = 1;
  let arrivedByJump = false;
  let afterDaCapo = false;
  let i = 0;
  while (i < measures.length) {
    if (order.length >= bound) throw new RangeError(`Repeat expansion exceeded ${bound} measures.`);
    const m = measures[i];
    if (!m) break;
    if (m.repeatForward) {
      repeatStart = i;
      if (!arrivedByJump) pass = 1;
    }
    arrivedByJump = false;
    const startEnding = m.endings.find((e) => e.type === 'start') ?? m.endings[0];
    if (startEnding) {
      const take = afterDaCapo
        ? startEnding.numbers.includes(Math.max(...collectEndingNumbers(measures, i)))
        : startEnding.numbers.includes(pass);
      if (!take) {
        let j = i;
        while (j < measures.length && !(measures[j]?.endings ?? []).some((e) => e.type !== 'start')) j++;
        i = j + 1;
        continue;
      }
    }
    if (afterDaCapo && m.navigation.tocoda) {
      const coda = measures.findIndex((x, k) => k > i && x.navigation.coda);
      order.push({ index: i, pass });
      if (coda >= 0) {
        i = coda;
        continue;
      }
    } else {
      order.push({ index: i, pass });
    }
    if (afterDaCapo && m.navigation.fine) break;
    if (m.repeatBackward && !afterDaCapo) {
      const count = jumps.get(i) ?? 0;
      if (count < m.repeatBackward.times - 1) {
        jumps.set(i, count + 1);
        pass++;
        i = repeatStart;
        arrivedByJump = true;
        continue;
      }
      jumps.delete(i);
      repeatStart = i + 1;
    }
    if (!afterDaCapo && (m.navigation.dacapo || m.navigation.dalsegno)) {
      afterDaCapo = true;
      const segno = m.navigation.dalsegno ? measures.findIndex((x) => x.navigation.segno) : 0;
      i = Math.max(0, segno);
      pass = 1;
      continue;
    }
    i++;
  }
  return order;
}

function collectEndingNumbers(measures: MeasureInfo[], from: number): number[] {
  // All ending numbers in the bracket group starting at `from`.
  const nums: number[] = [];
  for (let k = from; k < measures.length; k++) {
    const ends = measures[k]?.endings ?? [];
    if (ends.length === 0 && k > from) break;
    for (const e of ends) nums.push(...e.numbers);
  }
  return nums.length ? nums : [1];
}

function chooseMelody(score: Score): { partId: string; voice: string } {
  let best = { partId: score.parts[0]?.id ?? 'P1', voice: '1', count: -1 };
  for (const p of score.parts) {
    if (p.isPercussion) continue;
    const byVoice = new Map<string, number>();
    for (const n of p.notes) if (n.lyrics.length) byVoice.set(n.voice, (byVoice.get(n.voice) ?? 0) + 1);
    for (const [voice, count] of byVoice) if (count > best.count) best = { partId: p.id, voice, count };
  }
  if (best.count <= 0) {
    // No lyrics anywhere: first pitched part, its first voice.
    const p = score.parts.find((x) => !x.isPercussion) ?? score.parts[0];
    best = { partId: p?.id ?? 'P1', voice: p?.notes.find((n) => !n.isRest)?.voice ?? '1', count: 0 };
  }
  return { partId: best.partId, voice: best.voice };
}

function joinSyllables(items: { text: string; syllabic: Syllabic }[]): string {
  let out = '';
  for (const s of items) out += s.text + (s.syllabic === 'begin' || s.syllabic === 'middle' ? '' : ' ');
  return out.trim();
}

/** Highest verse number sung on the melody line (1 when there are no lyrics). */
export function verseCount(score: Score): number {
  const melody = chooseMelody(score);
  let most = 1;
  for (const p of score.parts) {
    if (p.id !== melody.partId) continue;
    for (const n of p.notes) if (n.voice === melody.voice) for (const l of n.lyrics) most = Math.max(most, l.verse);
  }
  return Math.min(12, most);
}

export function compileTimeline(score: Score): PerformanceTimeline {
  const warnings: string[] = [];
  const asWritten = expandMeasureOrder(score.measures);
  const first = score.measures[0];
  const beatsPerBar = first ? first.time.beats : 4;
  const compound = !!first && first.time.beatType === 8 && first.time.beats % 3 === 0 && first.time.beats > 3;
  const beatQ = first ? (compound ? rat(12, first.time.beatType) : rat(4, first.time.beatType)) : rat(1);
  const barBeats = compound ? beatsPerBar / 3 : beatsPerBar;

  // Verses without repeat signs (verse 2, 3… under the same notes): sing the whole song once per
  // verse, with a bar's breath between verses. Songs whose repeats already carry the verses play as written.
  const verses = verseCount(score);
  const usesRepeats = asWritten.some((o) => o.pass > 1);
  const order =
    verses > 1 && !usesRepeats
      ? Array.from({ length: verses }, (_, v) => asWritten.map((o) => ({ index: o.index, pass: v + 1 }))).flat()
      : asWritten;
  const verseGap = mul(beatQ, rat(barBeats));

  // 1. Measure occurrences and tempo segments.
  const measures: MeasureOccurrence[] = [];
  const tempo: TempoSegment[] = [];
  let pos: Rat = ZERO;
  for (const [occ, o] of order.entries()) {
    const m = score.measures[o.index];
    if (!m) continue;
    if (occ > 0 && o.pass !== order[occ - 1]?.pass && !usesRepeats) pos = add(pos, verseGap);
    for (const t of m.tempos) {
      const at = add(pos, t.offset);
      const last = tempo[tempo.length - 1];
      if (last && cmp(last.start, at) === 0) last.qpm = t.qpm;
      else if (!last || last.qpm !== t.qpm) tempo.push({ start: at, qpm: t.qpm, startSec: 0 });
    }
    measures.push({
      occ,
      measureIndex: o.index,
      pass: o.pass,
      start: pos,
      duration: m.duration,
      startSec: 0,
      endSec: 0,
    });
    pos = add(pos, m.duration);
  }
  const totalQ = pos;
  if (tempo.length === 0 || cmp(tempo[0]?.start ?? ZERO, ZERO) > 0)
    tempo.unshift({ start: ZERO, qpm: tempo[0]?.qpm ?? 120, startSec: 0 });
  for (let k = 1; k < tempo.length; k++) {
    const prev = tempo[k - 1];
    const cur = tempo[k];
    if (prev && cur) cur.startSec = prev.startSec + (toNumber(sub(cur.start, prev.start)) * 60) / prev.qpm;
  }
  const secAt = (q: Rat): number => {
    let seg = tempo[0];
    for (const s of tempo) {
      if (le(s.start, q)) seg = s;
      else break;
    }
    if (!seg) return 0;
    return seg.startSec + (toNumber(sub(q, seg.start)) * 60) / seg.qpm;
  };
  for (const m of measures) {
    m.startSec = secAt(m.start);
    m.endSec = secAt(add(m.start, m.duration));
  }

  // 2. Note occurrences and sound events (ties merged; slurs never remove attacks).
  const notesByMeasure = new Map<string, WrittenNote[]>();
  for (const p of score.parts) {
    for (const n of p.notes) {
      const key = `${p.id}|${n.measureIndex}`;
      const list = notesByMeasure.get(key) ?? [];
      list.push(n);
      notesByMeasure.set(key, list);
    }
  }
  const noteOccs: NoteOccurrence[] = [];
  const events: SoundEvent[] = [];
  const activeTies = new Map<string, SoundEvent>();
  let graceSkipped = 0;
  for (const p of score.parts) {
    activeTies.clear();
    for (const m of measures) {
      const list = notesByMeasure.get(`${p.id}|${m.measureIndex}`) ?? [];
      const sorted = [...list].sort((a, b) => cmp(a.offset, b.offset));
      for (const n of sorted) {
        if (n.grace) {
          graceSkipped++;
          continue;
        }
        const start = add(m.start, n.offset);
        const occ: NoteOccurrence = {
          id: `${n.id}@${m.occ}`,
          noteId: n.id,
          partId: p.id,
          voice: n.voice,
          occ: m.occ,
          pass: m.pass,
          start,
          duration: n.duration,
        };
        noteOccs.push(occ);
        if (n.isRest) continue;
        const midi = n.soundingMidi ?? n.percussionKey;
        if (midi === undefined) continue;
        const key = `${p.id}|${n.staff}|${midi}`;
        const tied = n.tieStop ? activeTies.get(key) : undefined;
        if (tied && cmp(add(tied.start, tied.duration), start) === 0) {
          tied.duration = add(tied.duration, n.duration);
          tied.noteOccurrenceIds.push(occ.id);
          tied.writtenNoteIds.push(n.id);
          occ.soundEventId = tied.id;
          if (!n.tieStart) activeTies.delete(key);
          continue;
        }
        let velocity = n.velocity;
        if (n.articulations.includes('accent') || n.articulations.includes('strong-accent')) velocity += 14;
        const ev: SoundEvent = {
          id: `ev:${occ.id}`,
          partId: p.id,
          voice: n.voice,
          staff: n.staff,
          midi,
          percussion: p.isPercussion || n.percussionKey !== undefined,
          start,
          duration: n.articulations.includes('staccato') ? mul(n.duration, rat(1, 2)) : n.duration,
          startSec: 0,
          endSec: 0,
          velocity: Math.max(1, Math.min(127, velocity)),
          noteOccurrenceIds: [occ.id],
          writtenNoteIds: [n.id],
        };
        occ.soundEventId = ev.id;
        events.push(ev);
        if (n.tieStart) activeTies.set(key, ev);
        else activeTies.delete(key);
      }
    }
  }
  if (graceSkipped) warnings.push(`${graceSkipped} grace notes are shown in the score but not played.`);
  events.sort((a, b) => cmp(a.start, b.start) || a.midi - b.midi);
  for (const e of events) {
    e.startSec = secAt(e.start);
    e.endSec = secAt(add(e.start, e.duration));
  }
  noteOccs.sort((a, b) => cmp(a.start, b.start));

  // 3. Lyrics on the melody line, by verse, spanning melismas and ties.
  const melody = chooseMelody(score);
  const lineId = `melody:${melody.partId}:v${melody.voice}`;
  const written = new Map(score.parts.flatMap((p) => p.notes.map((n) => [n.id, n] as const)));
  const melodyOccs = noteOccs.filter((o) => {
    const n = written.get(o.noteId);
    return o.partId === melody.partId && o.voice === melody.voice && n && !n.chordWithPrevious;
  });
  const lyrics: LyricOccurrence[] = [];
  let current: (LyricOccurrence & { extend: boolean }) | undefined;
  let slurDepth = 0;
  const close = () => {
    if (current) {
      const { extend: _extend, ...rest } = current;
      lyrics.push(rest);
    }
    current = undefined;
  };
  for (const o of melodyOccs) {
    const n = written.get(o.noteId);
    if (!n) continue;
    const underSlur = slurDepth > 0;
    for (const s of n.slurs) {
      if (s.type === 'start') slurDepth++;
      else if (s.type === 'stop') slurDepth = Math.max(0, slurDepth - 1);
    }
    if (n.isRest) {
      close();
      slurDepth = 0;
      continue;
    }
    const ly =
      n.lyrics.find((l) => l.verse === o.pass) ?? (n.lyrics.every((l) => l.verse === 1) ? n.lyrics[0] : undefined);
    const end = add(o.start, o.duration);
    if (ly) {
      close();
      current = {
        id: `ly:${o.id}:v${ly.verse}`,
        lyricId: `${n.id}:v${ly.verse}`,
        verse: ly.verse,
        text: ly.text,
        syllabic: ly.syllabic,
        noteIds: [n.id],
        noteOccurrenceIds: [o.id],
        soundEventIds: o.soundEventId ? [o.soundEventId] : [],
        start: o.start,
        end,
        startSec: 0,
        endSec: 0,
        lineId: '',
        extend: ly.extend,
      };
    } else if (current && (n.tieStop || current.extend || underSlur) && cmp(current.end, o.start) === 0) {
      current.noteIds.push(n.id);
      current.noteOccurrenceIds.push(o.id);
      if (o.soundEventId && !current.soundEventIds.includes(o.soundEventId)) current.soundEventIds.push(o.soundEventId);
      current.end = end;
    } else {
      close();
    }
  }
  close();
  for (const l of lyrics) {
    l.startSec = secAt(l.start);
    l.endSec = secAt(l.end);
  }

  // 4. Phrases (sung lines).
  const eventById = new Map(events.map((e) => [e.id, e]));
  const phrases: Phrase[] = [];
  let bucket: LyricOccurrence[] = [];
  const flush = () => {
    if (bucket.length === 0) return;
    const index = phrases.length;
    const id = `line-${index + 1}`;
    const midis = bucket.flatMap((l) => l.soundEventIds.map((e) => eventById.get(e)?.midi ?? 60));
    for (const l of bucket) l.lineId = id;
    const firstL = bucket[0];
    const lastL = bucket[bucket.length - 1];
    if (!firstL || !lastL) return;
    phrases.push({
      id,
      index,
      text: joinSyllables(bucket),
      lyricIds: bucket.map((l) => l.id),
      start: firstL.start,
      end: lastL.end,
      startSec: firstL.startSec,
      endSec: lastL.endSec,
      minMidi: Math.min(...midis),
      maxMidi: Math.max(...midis),
      firstMidi: midis[0] ?? 60,
    });
    bucket = [];
  };
  lyrics.forEach((l, k) => {
    bucket.push(l);
    const next = lyrics[k + 1];
    const wordEnd = l.syllabic === 'end' || l.syllabic === 'single';
    if (!next) return;
    const longNote = toNumber(sub(l.end, l.start)) >= 1.5;
    const gap = toNumber(sub(next.start, l.end)) >= 1;
    const passChange =
      measures.find((m) => le(m.start, next.start) && lt(next.start, add(m.start, m.duration)))?.pass !==
      measures.find((m) => le(m.start, l.start) && lt(l.start, add(m.start, m.duration)))?.pass;
    const t = l.text.trim();
    if (
      gap ||
      passChange ||
      (wordEnd && /[.!?;:]["»”’)]*$/.test(t)) ||
      (wordEnd && /,["»”’)]*$/.test(t) && longNote) ||
      (wordEnd && bucket.length >= 14)
    ) {
      flush();
    }
  });
  flush();

  // 5. Chords from written harmony symbols, in performance order.
  const chords: ChordOccurrence[] = [];
  for (const m of measures) {
    const info = score.measures[m.measureIndex];
    for (const h of info?.harmonies ?? []) {
      const { root, bass, pcs } = harmonyPcs(h);
      chords.push({
        id: `${h.id}@${m.occ}`,
        harmonyId: h.id,
        text: h.text,
        rootPc: root,
        bassPc: bass,
        pcs,
        start: add(m.start, h.offset),
        end: totalQ,
        startSec: 0,
        endSec: 0,
      });
    }
  }
  chords.sort((a, b) => cmp(a.start, b.start));
  chords.forEach((c, k) => {
    const next = chords[k + 1];
    if (next) c.end = next.start;
    c.startSec = secAt(c.start);
    c.endSec = secAt(c.end);
  });

  // 6. Beat grid (pickup beats align to the end of a short first measure).
  const beats: Beat[] = [];
  const nominal = mul(beatQ, rat(barBeats));
  for (const m of measures) {
    const short = lt(m.duration, nominal);
    const count = Math.round(toNumber(m.duration) / toNumber(beatQ));
    const isFirst = m.occ === 0;
    for (let b = 0; b < count; b++) {
      const number = short && isFirst ? barBeats - count + b + 1 : b + 1;
      const q = add(m.start, mul(beatQ, rat(b)));
      beats.push({ q, sec: secAt(q), number, downbeat: number === 1, occ: m.occ });
    }
  }
  const firstOcc = measures[0];
  const pickupBeats =
    firstOcc && lt(firstOcc.duration, nominal) ? Math.round(toNumber(firstOcc.duration) / toNumber(beatQ)) : 0;

  const melodyEvents = events.filter((e) => e.partId === melody.partId && e.voice === melody.voice);
  const range = melodyEvents.length
    ? { min: Math.min(...melodyEvents.map((e) => e.midi)), max: Math.max(...melodyEvents.map((e) => e.midi)) }
    : { min: 60, max: 72 };

  return {
    scoreId: score.id,
    melody: { lineId, ...melody },
    measures,
    notes: noteOccs,
    events,
    lyrics,
    phrases,
    chords,
    beats,
    tempo,
    totalQ,
    durationSec: secAt(totalQ),
    beatsPerBar: barBeats,
    beatQ,
    pickupBeats,
    range,
    warnings,
  };
}
