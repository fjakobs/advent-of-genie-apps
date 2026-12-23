/**
 * Dev-only: compare a generated MusicXML against a reference MusicXML/MXL.
 * Usage: tsx scripts/eval/compare.ts <candidate.musicxml> <reference.mxl|.musicxml>
 *
 * Both files go through the app's own importer, so the comparison sees exactly what the stage
 * would play. The melody (the timeline's chosen guide voice) and every pitched note are aligned
 * as sequences (Needleman–Wunsch), so one missing note costs one note, not the rest of the song.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { importScoreFile } from '../../client/src/music/score/parseMusicXml';
import { compileTimeline } from '../../client/src/music/performance/timeline';
import type { Score, WrittenNote } from '../../client/src/music/score/types';

interface Tok {
  midi: number;
  /** Duration in quarter notes. */
  q: number;
  lyric: string;
  measure: number;
}

const val = (r: { n: number; d: number }) => r.n / r.d;
const clean = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');

function tokens(notes: readonly WrittenNote[]): Tok[] {
  return notes
    .filter((n) => !n.isRest && !n.grace && !n.tieStop && n.soundingMidi !== undefined)
    .map((n) => ({ midi: n.soundingMidi ?? 0, q: val(n.duration), lyric: clean(n.lyrics.find((l) => l.verse === 1)?.text ?? n.lyrics[0]?.text ?? ''), measure: n.measureIndex }));
}

function melody(score: Score): Tok[] {
  const { partId, voice } = compileTimeline(score).melody;
  const notes = score.parts.find((p) => p.id === partId)?.notes ?? [];
  // Top note of each chord in the melody voice.
  const byChord = new Map<string, WrittenNote>();
  for (const n of notes) {
    if (n.voice !== voice) continue;
    const prev = byChord.get(n.chordId);
    if (!prev || (n.soundingMidi ?? 0) > (prev.soundingMidi ?? 0)) byChord.set(n.chordId, n);
  }
  return tokens([...byChord.values()]);
}

function allPitched(score: Score): Tok[] {
  return score.parts.flatMap((p) => tokens(p.notes));
}

type Op = 'match' | 'sub' | 'ins' | 'del';

/** Global alignment on pitch (with an optional transposition applied to the candidate). */
function align(cand: Tok[], ref: Tok[], shift = 0): { op: Op; c?: Tok; r?: Tok }[] {
  const n = cand.length;
  const m = ref.length;
  const GAP = -1;
  const score = (a: Tok, b: Tok) => (a.midi + shift === b.midi ? 2 : -1);
  const d: number[][] = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j * GAP : j === 0 ? i * GAP : 0)));
  for (let i = 1; i <= n; i++) {
    const row = d[i];
    const up = d[i - 1];
    const ci = cand[i - 1];
    if (!row || !up || !ci) continue;
    for (let j = 1; j <= m; j++) {
      const rj = ref[j - 1];
      if (!rj) continue;
      row[j] = Math.max((up[j - 1] ?? 0) + score(ci, rj), (up[j] ?? 0) + GAP, (row[j - 1] ?? 0) + GAP);
    }
  }
  const out: { op: Op; c?: Tok; r?: Tok }[] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const here = d[i]?.[j] ?? 0;
    const ci = cand[i - 1];
    const rj = ref[j - 1];
    if (i > 0 && j > 0 && ci && rj && here === (d[i - 1]?.[j - 1] ?? 0) + score(ci, rj)) {
      out.push({ op: ci.midi + shift === rj.midi ? 'match' : 'sub', c: ci, r: rj });
      i--;
      j--;
    } else if (i > 0 && ci && here === (d[i - 1]?.[j] ?? 0) + GAP) {
      out.push({ op: 'ins', c: ci });
      i--;
    } else {
      if (rj) out.push({ op: 'del', r: rj });
      j--;
    }
  }
  return out.reverse();
}

export interface SeqReport {
  refNotes: number;
  candNotes: number;
  /** Semitones applied to the candidate for the best match (0 = same key). */
  transposition: number;
  pitchMatches: number;
  /** Matched pitches ÷ reference notes. */
  pitchRecall: number;
  /** Matched pitches ÷ candidate notes. */
  pitchPrecision: number;
  /** Among matched pitches: duration equal. */
  rhythmAgreement: number;
  /** Among matched pitches where the reference has a syllable: same syllable. */
  lyricAgreement: number | null;
  substitutions: number;
  missing: number;
  extra: number;
  /** First few disagreements, for reading by hand: [ref measure, ref midi, cand midi]. */
  firstDiffs: [number | null, number | null, number | null][];
}

function seqReport(cand: Tok[], ref: Tok[]): SeqReport {
  let best = { shift: 0, ops: align(cand, ref, 0), hits: -1 };
  for (const shift of [0, -12, 12, -7, 7, -5, 5, -2, 2, -1, 1]) {
    const ops = align(cand, ref, shift);
    const hits = ops.filter((o) => o.op === 'match').length;
    if (hits > best.hits) best = { shift, ops, hits };
  }
  const matched = best.ops.filter((o) => o.op === 'match');
  const withLyric = matched.filter((o) => o.r?.lyric);
  return {
    refNotes: ref.length,
    candNotes: cand.length,
    transposition: best.shift,
    pitchMatches: matched.length,
    pitchRecall: ref.length ? matched.length / ref.length : 0,
    pitchPrecision: cand.length ? matched.length / cand.length : 0,
    rhythmAgreement: matched.length ? matched.filter((o) => Math.abs((o.c?.q ?? 0) - (o.r?.q ?? 0)) < 1e-6).length / matched.length : 0,
    lyricAgreement: withLyric.length ? withLyric.filter((o) => o.c?.lyric === o.r?.lyric).length / withLyric.length : null,
    substitutions: best.ops.filter((o) => o.op === 'sub').length,
    missing: best.ops.filter((o) => o.op === 'del').length,
    extra: best.ops.filter((o) => o.op === 'ins').length,
    firstDiffs: best.ops
      .filter((o) => o.op !== 'match')
      .slice(0, 12)
      .map((o) => [o.r ? o.r.measure + 1 : null, o.r?.midi ?? null, o.c ? o.c.midi + best.shift : null]),
  };
}

export interface CompareReport {
  measures: { candidate: number; reference: number };
  meter: { candidate: string; reference: string };
  melody: SeqReport;
  allNotes: SeqReport;
}

const meterOf = (s: Score) => {
  const t = s.measures[0]?.time;
  return t ? `${t.beats}/${t.beatType}` : '?';
};

export async function compareScores(candidate: Uint8Array, candidateName: string, reference: Uint8Array, referenceName: string): Promise<CompareReport> {
  const c = await importScoreFile(candidate, candidateName, []);
  const r = await importScoreFile(reference, referenceName, []);
  return {
    measures: { candidate: c.measures.length, reference: r.measures.length },
    meter: { candidate: meterOf(c), reference: meterOf(r) },
    melody: seqReport(melody(c), melody(r)),
    allNotes: seqReport(allPitched(c), allPitched(r)),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [cand, ref] = process.argv.slice(2);
  if (!cand || !ref) throw new Error('Usage: tsx scripts/eval/compare.ts <candidate> <reference>');
  const report = await compareScores(new Uint8Array(readFileSync(cand)), cand, new Uint8Array(readFileSync(ref)), ref);
  console.log(JSON.stringify(report, null, 1));
}
