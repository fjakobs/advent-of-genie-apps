/**
 * MusicXML (partwise, 3.x/4.0) → normalized Score. Honors divisions, backup, forward,
 * chord, part transposition, ties, slurs, lyrics by verse, repeats/endings, tempo and harmony.
 * Every import (the practice edition included) goes through importScoreFile().
 */
import { add, gt, le, max, rat, ZERO, type Rat } from '../core/rational';
import { extractMxl, isZip, SCORE_LIMITS, ScoreFileError } from '../core/mxl';
import { child, childrenNamed, numOf, parseXml, textOf, XmlError, type XmlElement } from '../core/xml';
import type {
  Correction,
  EndingMark,
  Harmony,
  LyricMark,
  MeasureInfo,
  Part,
  Pitch,
  Score,
  ScoreSource,
  Step,
  Syllabic,
  TempoMark,
} from './types';

const STEP_SEMIS: Record<Step, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const STEPS: Step[] = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const DYNAMIC_VELOCITY: Record<string, number> = {
  ppp: 28,
  pp: 38,
  p: 52,
  mp: 66,
  mf: 80,
  f: 94,
  ff: 106,
  fff: 116,
  sf: 100,
  sfz: 104,
  fp: 90,
};
const NOTE_TYPE_QUARTERS: Record<string, Rat> = {
  maxima: rat(32),
  long: rat(16),
  breve: rat(8),
  whole: rat(4),
  half: rat(2),
  quarter: rat(1),
  eighth: rat(1, 2),
  '16th': rat(1, 4),
  '32nd': rat(1, 8),
  '64th': rat(1, 16),
  '128th': rat(1, 32),
};

export const isStep = (s: string | undefined): s is Step => STEPS.some((x) => x === s);
const slurType = (t: string | undefined): 'start' | 'stop' | 'continue' =>
  t === 'stop' ? 'stop' : t === 'continue' ? 'continue' : 'start';
export const pitchToMidi = (p: Pitch): number => (p.octave + 1) * 12 + STEP_SEMIS[p.step] + p.alter;

export function beatUnitQuarters(type: string, dots: number): Rat {
  const base = NOTE_TYPE_QUARTERS[type] ?? rat(1);
  let total = base;
  let part = base;
  for (let i = 0; i < dots; i++) {
    part = { n: part.n, d: part.d * 2 };
    total = add(total, rat(part.n, part.d));
  }
  return total;
}

async function hashBytes(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const digest = await subtle.digest('SHA-256', new Uint8Array(bytes));
    return 'sha256:' + [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  let h = 0x811c9dc5;
  for (const b of bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return 'fnv1a:' + h.toString(16).padStart(8, '0');
}

function parseVerse(attr: string | undefined, ordinal: number): number {
  const n = attr ? parseInt(attr.replace(/\D+/g, ''), 10) : NaN;
  return Number.isFinite(n) && n > 0 ? n : ordinal;
}

interface PartState {
  divisions: number;
  transpose: number;
  velocity: number;
  time: { beats: number; beatType: number };
  keyFifths: number;
}

/** Parses MusicXML text into a Score. `source` is kept verbatim and never mutated. */
export function parseMusicXml(xml: string, source: ScoreSource, corrections: readonly Correction[] = []): Score {
  let doc: XmlElement;
  try {
    doc = parseXml(xml);
  } catch (e) {
    throw new ScoreFileError(`This file is not valid XML (${e instanceof XmlError ? e.message : 'parse error'}).`);
  }
  if (doc.name === 'score-timewise') {
    throw new ScoreFileError('Timewise MusicXML is not supported yet. Export the score as partwise MusicXML.');
  }
  if (doc.name !== 'score-partwise') throw new ScoreFileError('This file is not a MusicXML score.');

  const title =
    textOf(child(doc, 'work'), 'work-title') ||
    textOf(doc, 'movement-title') ||
    source.fileName.replace(/\.[^.]+$/, '');
  const ident = child(doc, 'identification');
  const composer = childrenNamed(ident, 'creator')
    .find((c) => c.attrs.type === 'composer')
    ?.text.trim();
  const edition = childrenNamed(child(ident, 'miscellaneous'), 'miscellaneous-field')
    .find((f) => f.attrs.name === 'edition')
    ?.text.trim();

  const partList = child(doc, 'part-list');
  const scoreParts = new Map<string, XmlElement>();
  for (const sp of childrenNamed(partList, 'score-part')) if (sp.attrs.id) scoreParts.set(sp.attrs.id, sp);

  const measureInfos: MeasureInfo[] = [];
  const parts: Part[] = [];
  const xmlParts = childrenNamed(doc, 'part');
  if (xmlParts.length === 0) throw new ScoreFileError('The score has no parts.');

  xmlParts.forEach((xp, partIndex) => {
    const partId = xp.attrs.id ?? `P${partIndex + 1}`;
    const sp = scoreParts.get(partId);
    const midiInst = child(sp, 'midi-instrument');
    const part: Part = {
      id: partId,
      name: textOf(sp, 'part-name') || `Part ${partIndex + 1}`,
      transpose: 0,
      isPercussion: numOf(midiInst, 'midi-channel') === 10,
      midiProgram: numOf(midiInst, 'midi-program'),
      notes: [],
    };
    const st: PartState = { divisions: 1, transpose: 0, velocity: 80, time: { beats: 4, beatType: 4 }, keyFifths: 0 };
    let page = 1;
    let system = 0;
    let measureStart: Rat = ZERO;
    let sawUnpitched = false;

    childrenNamed(xp, 'measure').forEach((xm, mIndex) => {
      const number = xm.attrs.number ?? String(mIndex + 1);
      let cursor = 0; // divisions
      let maxCursor = 0;
      let lastOnset = 0;
      /** Where the last sounding note ends, and whether a rest runs past it (divisions). */
      let noteEnd = 0;
      let restEnd = 0;
      let noteCounter = 0;
      let lastChordId = '';
      const tempos: TempoMark[] = [];
      const harmonies: Harmony[] = [];
      const endings: EndingMark[] = [];
      let repeatForward = false;
      let repeatBackward: { times: number } | undefined;
      const navigation: MeasureInfo['navigation'] = {};

      const toQ = (div: number): Rat => rat(Math.round(div * 1000), Math.round(st.divisions * 1000));

      const readSound = (
        snd: XmlElement | undefined,
        offsetDiv: number,
        beatUnit?: TempoMark['beatUnit'],
        text?: string
      ) => {
        if (!snd && !beatUnit) return;
        const tempoAttr = snd?.attrs.tempo !== undefined ? Number(snd.attrs.tempo) : undefined;
        let qpm: number | undefined;
        if (tempoAttr !== undefined && Number.isFinite(tempoAttr) && tempoAttr > 0) qpm = tempoAttr;
        else if (beatUnit) {
          const unit = beatUnitQuarters(beatUnit.type, beatUnit.dots);
          qpm = (beatUnit.perMinute * unit.n) / unit.d;
        }
        // One tempo per direction: <sound tempo> is already in quarter notes and wins over the
        // printed metronome, so equivalent instructions are never applied twice.
        if (qpm !== undefined && partIndex === 0) tempos.push({ offset: toQ(offsetDiv), qpm, beatUnit, text });
        if (snd) {
          if (snd.attrs.dynamics !== undefined) {
            const d = Number(snd.attrs.dynamics);
            if (Number.isFinite(d)) st.velocity = Math.max(1, Math.min(127, Math.round((d / 100) * 90)));
          }
          if (snd.attrs.dacapo === 'yes') navigation.dacapo = true;
          if (snd.attrs.dalsegno) navigation.dalsegno = true;
          if (snd.attrs.segno) navigation.segno = true;
          if (snd.attrs.fine !== undefined) navigation.fine = true;
          if (snd.attrs.tocoda) navigation.tocoda = true;
          if (snd.attrs.coda) navigation.coda = true;
        }
      };

      for (const node of xm.children) {
        switch (node.name) {
          case 'print': {
            if (node.attrs['new-page'] === 'yes' && mIndex > 0) page++;
            if ((node.attrs['new-system'] === 'yes' || node.attrs['new-page'] === 'yes') && mIndex > 0) system++;
            break;
          }
          case 'attributes': {
            const div = numOf(node, 'divisions');
            if (div && div > 0) st.divisions = div;
            const key = child(node, 'key');
            const fifths = numOf(key, 'fifths');
            if (fifths !== undefined) st.keyFifths = fifths;
            const time = child(node, 'time');
            const beats = textOf(time, 'beats');
            const beatType = numOf(time, 'beat-type');
            if (beats && beatType) {
              const b = beats.split('+').reduce((s, x) => s + (Number(x) || 0), 0);
              if (b > 0) st.time = { beats: b, beatType };
            }
            const tr = child(node, 'transpose');
            if (tr) {
              st.transpose = (numOf(tr, 'chromatic') ?? 0) + 12 * (numOf(tr, 'octave-change') ?? 0);
              if (child(tr, 'double')) st.transpose -= 12;
              part.transpose = st.transpose;
            }
            break;
          }
          case 'backup': {
            cursor = Math.max(0, cursor - (numOf(node, 'duration') ?? 0));
            break;
          }
          case 'forward': {
            cursor += numOf(node, 'duration') ?? 0;
            maxCursor = Math.max(maxCursor, cursor);
            break;
          }
          case 'direction': {
            const offsetDiv = cursor + (numOf(node, 'offset') ?? 0);
            let beatUnit: TempoMark['beatUnit'];
            let words: string | undefined;
            for (const dt of childrenNamed(node, 'direction-type')) {
              const metro = child(dt, 'metronome');
              const unitType = textOf(metro, 'beat-unit');
              const perMinute = numOf(metro, 'per-minute');
              if (unitType && perMinute) {
                beatUnit = { type: unitType, dots: childrenNamed(metro, 'beat-unit-dot').length, perMinute };
              }
              const w = textOf(dt, 'words');
              if (w) words = w;
              const dyn = child(dt, 'dynamics');
              const mark = dyn?.children[0]?.name;
              if (mark && DYNAMIC_VELOCITY[mark]) st.velocity = DYNAMIC_VELOCITY[mark] ?? st.velocity;
              if (child(dt, 'segno')) navigation.segno = true;
              if (child(dt, 'coda')) navigation.coda = true;
            }
            readSound(child(node, 'sound'), offsetDiv, beatUnit, words);
            break;
          }
          case 'sound': {
            readSound(node, cursor);
            break;
          }
          case 'harmony': {
            const root = child(node, 'root');
            const step = textOf(root, 'root-step');
            if (!isStep(step)) break;
            const alter = numOf(root, 'root-alter') ?? 0;
            const kindEl = child(node, 'kind');
            const kind = kindEl?.text.trim() || 'major';
            const bassEl = child(node, 'bass');
            const bassStep = textOf(bassEl, 'bass-step');
            const text =
              kindEl?.attrs.text !== undefined
                ? `${step}${alter === -1 ? 'b' : alter === 1 ? '#' : ''}${kindEl.attrs.text}`
                : harmonyText(step, alter, kind);
            harmonies.push({
              id: `${partId}-m${mIndex}-h${harmonies.length}`,
              offset: toQ(cursor + (numOf(node, 'offset') ?? 0)),
              root: { step, alter },
              kind,
              bass: isStep(bassStep) ? { step: bassStep, alter: numOf(bassEl, 'bass-alter') ?? 0 } : undefined,
              text,
            });
            break;
          }
          case 'barline': {
            const rep = child(node, 'repeat');
            if (rep?.attrs.direction === 'forward') repeatForward = true;
            if (rep?.attrs.direction === 'backward') {
              const times = Number(rep.attrs.times ?? '2');
              repeatBackward = { times: Number.isFinite(times) && times >= 2 ? Math.min(times, 16) : 2 };
            }
            const end = child(node, 'ending');
            if (end) {
              const numbers = (end.attrs.number ?? '1')
                .split(/[,\s]+/)
                .map((s) => parseInt(s, 10))
                .filter((n) => Number.isFinite(n) && n > 0);
              const type = end.attrs.type;
              if (type === 'start' || type === 'stop' || type === 'discontinue') endings.push({ numbers, type });
            }
            if (child(node, 'segno')) navigation.segno = true;
            if (child(node, 'coda')) navigation.coda = true;
            break;
          }
          case 'note': {
            const isChord = !!child(node, 'chord');
            const grace = !!child(node, 'grace');
            const isRest = !!child(node, 'rest');
            const durDiv = grace ? 0 : (numOf(node, 'duration') ?? 0);
            const onsetDiv = isChord ? lastOnset : cursor;
            if (!isChord) {
              lastOnset = cursor;
              cursor += durDiv;
              maxCursor = Math.max(maxCursor, cursor);
            }
            if (isRest) restEnd = Math.max(restEnd, onsetDiv + durDiv);
            else if (!grace) noteEnd = Math.max(noteEnd, onsetDiv + durDiv);
            const voice = textOf(node, 'voice') || '1';
            const staff = numOf(node, 'staff') ?? 1;
            const id = `${partId}-m${mIndex}-n${noteCounter++}`;
            const chordId = isChord && lastChordId ? lastChordId : id;
            lastChordId = chordId;

            let written: Pitch | undefined;
            let percussionKey: number | undefined;
            const p = child(node, 'pitch');
            if (p) {
              const step = textOf(p, 'step');
              if (isStep(step)) written = { step, alter: numOf(p, 'alter') ?? 0, octave: numOf(p, 'octave') ?? 4 };
            }
            const unp = child(node, 'unpitched');
            if (unp) {
              sawUnpitched = true;
              const inst = child(node, 'instrument')?.attrs.id;
              const midiUnp = inst
                ? numOf(
                    childrenNamed(sp, 'midi-instrument').find((m) => m.attrs.id === inst),
                    'midi-unpitched'
                  )
                : undefined;
              percussionKey = midiUnp !== undefined ? midiUnp - 1 : 38;
            }

            const ties = childrenNamed(node, 'tie');
            const notations = childrenNamed(node, 'notations');
            const tied = notations.flatMap((n) => childrenNamed(n, 'tied'));
            const tieTypes = ties.length ? ties.map((t) => t.attrs.type) : tied.map((t) => t.attrs.type);
            const slurs = notations
              .flatMap((n) => childrenNamed(n, 'slur'))
              .map((s) => ({
                type: slurType(s.attrs.type),
                number: Number(s.attrs.number ?? '1') || 1,
              }));
            const articulations = notations.flatMap((n) => [
              ...childrenNamed(n, 'articulations').flatMap((a) => a.children.map((c) => c.name)),
              ...(childrenNamed(n, 'fermata').length ? ['fermata'] : []),
            ]);
            const lyrics: LyricMark[] = childrenNamed(node, 'lyric')
              .map((ly, i): LyricMark | undefined => {
                const texts = childrenNamed(ly, 'text').map((t) => t.text);
                if (texts.length === 0) return undefined;
                const syl = textOf(ly, 'syllabic');
                const syllabic: Syllabic = syl === 'begin' || syl === 'middle' || syl === 'end' ? syl : 'single';
                return {
                  verse: parseVerse(ly.attrs.number, i + 1),
                  text: texts.join('‿'),
                  syllabic,
                  extend: !!child(ly, 'extend'),
                };
              })
              .filter((l): l is LyricMark => !!l);

            part.notes.push({
              id,
              partId,
              measureIndex: mIndex,
              staff,
              voice,
              offset: toQ(onsetDiv),
              duration: toQ(durDiv),
              isRest,
              grace,
              chordWithPrevious: isChord,
              chordId,
              written,
              soundingMidi: written ? pitchToMidi(written) + st.transpose : undefined,
              percussionKey,
              tieStart: tieTypes.includes('start'),
              tieStop: tieTypes.includes('stop'),
              slurs,
              articulations,
              velocity: st.velocity,
              lyrics,
              region: {
                page,
                systemIndex: system,
                measureNumber: number,
                defaultX: node.attrs['default-x'] !== undefined ? Number(node.attrs['default-x']) : undefined,
                defaultY: node.attrs['default-y'] !== undefined ? Number(node.attrs['default-y']) : undefined,
              },
            });
            break;
          }
          default:
            break;
        }
      }

      const nominal = rat(st.time.beats * 4, st.time.beatType);
      // A rest longer than the bar (a whole rest in 2/4, a common misreading of an empty staff)
      // must not stretch the bar: when no note goes past the bar line, the bar keeps its length.
      const restOnlyOverflow = gt(toQ(restEnd), nominal) && le(toQ(noteEnd), nominal);
      const contentDur = restOnlyOverflow ? max(toQ(noteEnd), nominal) : toQ(maxCursor);
      const implicit = xm.attrs.implicit === 'yes';
      const existing = measureInfos[mIndex];
      if (!existing) {
        measureInfos.push({
          index: mIndex,
          number,
          start: measureStart,
          duration: maxCursor > 0 ? contentDur : nominal,
          implicit,
          time: { ...st.time },
          keyFifths: st.keyFifths,
          repeatForward,
          repeatBackward,
          endings,
          tempos,
          harmonies,
          navigation,
          region: { page, systemIndex: system, measureNumber: number },
        });
      } else {
        // Parallel parts: the measure lasts as long as its longest part; simultaneous notes don't add.
        existing.duration = max(existing.duration, maxCursor > 0 ? contentDur : ZERO);
        existing.repeatForward ||= repeatForward;
        existing.repeatBackward ??= repeatBackward;
        if (existing.endings.length === 0) existing.endings.push(...endings);
        if (existing.tempos.length === 0) existing.tempos.push(...tempos);
        if (existing.harmonies.length === 0) existing.harmonies.push(...harmonies);
        Object.assign(existing.navigation, navigation);
      }
      measureStart = add(measureStart, measureInfos[mIndex]?.duration ?? contentDur);
    });
    if (sawUnpitched) part.isPercussion = true;
    parts.push(part);
  });

  // Recompute measure starts now that all parts have contributed to durations.
  let pos: Rat = ZERO;
  for (const m of measureInfos) {
    m.start = pos;
    pos = add(pos, m.duration);
  }

  const score: Score = {
    id: source.hash,
    title,
    composer,
    edition,
    parts,
    measures: measureInfos,
    source: Object.freeze({ ...source }),
    corrections: Object.freeze([...corrections]),
    version: 0,
  };
  return applyCorrections(score, corrections);
}

function harmonyText(step: Step, alter: number, kind: string): string {
  const acc = alter === -1 ? 'b' : alter === 1 ? '#' : alter === -2 ? 'bb' : alter === 2 ? '##' : '';
  const suffix: Record<string, string> = {
    major: '',
    minor: 'm',
    dominant: '7',
    'major-seventh': 'maj7',
    'minor-seventh': 'm7',
    diminished: 'dim',
    augmented: 'aug',
    'suspended-fourth': 'sus4',
    'suspended-second': 'sus2',
    'half-diminished': 'm7b5',
    'diminished-seventh': 'dim7',
    'major-sixth': '6',
    'minor-sixth': 'm6',
  };
  return `${step}${acc}${suffix[kind] ?? ''}`;
}

/** Applies versioned corrections in version order. The source text is never touched. */
export function applyCorrections(score: Score, corrections: readonly Correction[]): Score {
  if (corrections.length === 0) return score;
  const sorted = [...corrections].sort((a, b) => a.version - b.version);
  const parts = score.parts.map((p) => ({ ...p, notes: p.notes.map((n) => ({ ...n, lyrics: [...n.lyrics] })) }));
  const byId = new Map(parts.flatMap((p) => p.notes.map((n) => [n.id, { n, p }] as const)));
  for (const c of sorted) {
    const hit = byId.get(c.noteId);
    if (!hit) continue;
    if (c.kind === 'lyric') {
      const ly = hit.n.lyrics.find((l) => l.verse === c.verse);
      if (ly) ly.text = c.text;
      else hit.n.lyrics.push({ verse: c.verse, text: c.text, syllabic: 'single', extend: false });
    } else {
      hit.n.written = c.pitch;
      hit.n.soundingMidi = pitchToMidi(c.pitch) + hit.p.transpose;
    }
  }
  return { ...score, parts, corrections: Object.freeze(sorted), version: sorted[sorted.length - 1]?.version ?? 0 };
}

/** Single entry point for every score: the embedded practice edition and user uploads. */
export async function importScoreFile(
  bytes: Uint8Array,
  fileName: string,
  corrections: readonly Correction[] = []
): Promise<Score> {
  if (bytes.byteLength > SCORE_LIMITS.maxFileBytes) throw new ScoreFileError('The score file is larger than 5 MB.');
  if (bytes.byteLength === 0) throw new ScoreFileError('The score file is empty.');
  const hash = await hashBytes(bytes);
  let xml: string;
  let format: ScoreSource['format'];
  if (isZip(bytes)) {
    xml = (await extractMxl(bytes)).xml;
    format = 'mxl';
  } else {
    xml = new TextDecoder().decode(bytes);
    format = 'musicxml';
  }
  return parseMusicXml(xml, { fileName, format, byteLength: bytes.byteLength, hash, xml }, corrections);
}
