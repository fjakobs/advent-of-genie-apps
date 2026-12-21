/**
 * The embedded "Practice edition": the traditional O Tannenbaum melody with deliberately
 * different practice lyrics. Generated as real MusicXML 4.0 and imported through the same
 * path as any upload. Not to be used to answer recognition requests.
 */
import { el, serializeXml, type XmlNode } from '../core/xml';

interface SectionSpec {
  label: string;
  /** Pitch/duration tokens; duration in SIXTEENTH notes. Bars separated by |. */
  notes: string;
  /** Hyphenated syllables, one per note token. */
  lyrics: string;
  /** Chords at the four downbeats following the pickup. */
  chords: [string, string, string, string];
}

const A: SectionSpec = {
  label: 'A',
  notes: 'C4/4 | F4/3 F4/1 F4/4 G4/4 | A4/3 A4/1 A4/6 A4/2 | G4/2 A4/2 Bb4/4 E4/4 | G4/4 F4/4',
  lyrics: 'O Tan-nen-baum, o Tan-nen-baum, wie schön die Lich-ter glän-zen!',
  chords: ['F', 'Dm', 'C7', 'F'],
};
const B: SectionSpec = {
  label: 'B',
  notes: 'C5/4 | C5/2 A4/2 D5/4 C5/4 | C5/2 Bb4/2 Bb4/6 Bb4/2 | Bb4/2 G4/2 C5/4 Bb4/4 | Bb4/2 A4/2 A4/4',
  lyrics: 'Ein Stern er-hellt die Win-ter-nacht, und je-des Kind im Hau-se lacht.',
  chords: ['Dm', 'Bb', 'C7', 'F'],
};

export const PRACTICE_FORM = [A, B, A];
export const PRACTICE_TEMPO_QPM = 96;
export const PRACTICE_FILE_NAME = 'o-tannenbaum-practice-edition.musicxml';
export const PRACTICE_EXPECTED_LINES = [
  'O Tannenbaum, o Tannenbaum,',
  'wie schön die Lichter glänzen!',
  'Ein Stern erhellt die Winternacht,',
  'und jedes Kind im Hause lacht.',
  'O Tannenbaum, o Tannenbaum,',
  'wie schön die Lichter glänzen!',
];

const TYPE_BY_SIXTEENTHS: Record<number, { type: string; dots: number }> = {
  1: { type: '16th', dots: 0 },
  2: { type: 'eighth', dots: 0 },
  3: { type: 'eighth', dots: 1 },
  4: { type: 'quarter', dots: 0 },
  6: { type: 'quarter', dots: 1 },
  8: { type: 'half', dots: 0 },
  12: { type: 'half', dots: 1 },
};

interface StreamNote {
  step: string;
  alter: number;
  octave: number;
  dur: number; // sixteenths
  text: string;
  syllabic: 'single' | 'begin' | 'middle' | 'end';
  pos: number; // sixteenths from the start
  section?: string;
}

function syllables(lyrics: string): { text: string; syllabic: StreamNote['syllabic'] }[] {
  return lyrics.split(/\s+/).flatMap((word) => {
    const parts = word.split('-');
    return parts.map((text, i) => ({
      text,
      syllabic: parts.length === 1 ? 'single' : i === 0 ? 'begin' : i === parts.length - 1 ? 'end' : 'middle',
    }));
  });
}

function parseChord(name: string): XmlNode {
  const m = /^([A-G])(b|#)?(m|7|maj7|m7)?$/.exec(name);
  if (!m) throw new Error(`Unsupported chord ${name}`);
  const kind =
    m[3] === 'm'
      ? 'minor'
      : m[3] === '7'
        ? 'dominant'
        : m[3] === 'maj7'
          ? 'major-seventh'
          : m[3] === 'm7'
            ? 'minor-seventh'
            : 'major';
  const alter = m[2] === 'b' ? -1 : m[2] === '#' ? 1 : 0;
  return el('harmony', { 'print-frame': 'no' }, [
    el('root', {}, [el('root-step', {}, [m[1] ?? 'C']), ...(alter ? [el('root-alter', {}, [String(alter)])] : [])]),
    el('kind', { text: name.slice(1 + (m[2] ? 1 : 0)) }, [kind]),
  ]);
}

/** Builds the practice edition as MusicXML 4.0 text. */
export function buildPracticeMusicXml(): string {
  const BAR = 12; // 3/4 in sixteenths
  const PICKUP = 4;
  const stream: StreamNote[] = [];
  const chordsAt = new Map<number, string>();
  const sectionAt = new Map<number, string>();
  let pos = 0;
  for (const section of PRACTICE_FORM) {
    const tokens = section.notes.split(/[\s|]+/).filter(Boolean);
    const syl = syllables(section.lyrics);
    if (tokens.length !== syl.length)
      throw new Error(`Section ${section.label}: ${tokens.length} notes vs ${syl.length} syllables`);
    sectionAt.set(pos, section.label);
    section.chords.forEach((c, i) => chordsAt.set(pos + PICKUP + i * BAR, c));
    tokens.forEach((tok, i) => {
      const m = /^([A-G])(b|#)?(\d)\/(\d+)$/.exec(tok);
      if (!m) throw new Error(`Bad token ${tok}`);
      const s = syl[i];
      if (!s) throw new Error('Missing syllable');
      const dur = Number(m[4]);
      stream.push({
        step: m[1] ?? 'C',
        alter: m[2] === 'b' ? -1 : m[2] === '#' ? 1 : 0,
        octave: Number(m[3]),
        dur,
        text: s.text,
        syllabic: s.syllabic,
        pos,
      });
      pos += dur;
    });
  }
  const total = pos;

  // Measure layout: one-beat pickup, then full 3/4 bars; the 2-beat closing bar joins the next pickup.
  const measureStarts: number[] = [0];
  for (let p = PICKUP; p < total; p += BAR) measureStarts.push(p);
  const measures: XmlNode[] = measureStarts.map((start, mi) => {
    const end = mi + 1 < measureStarts.length ? (measureStarts[mi + 1] ?? total) : total;
    const kids: XmlNode[] = [];
    if (mi === 0) {
      kids.push(
        el('attributes', {}, [
          el('divisions', {}, ['4']),
          el('key', {}, [el('fifths', {}, ['-1']), el('mode', {}, ['major'])]),
          el('time', {}, [el('beats', {}, ['3']), el('beat-type', {}, ['4'])]),
          el('clef', {}, [el('sign', {}, ['G']), el('line', {}, ['2'])]),
        ]),
        el('direction', { placement: 'above' }, [
          el('direction-type', {}, [
            el('metronome', { parentheses: 'no' }, [el('beat-unit', {}, ['quarter']), el('per-minute', {}, ['96'])]),
          ]),
          el('sound', { tempo: '96' }),
        ])
      );
    }
    if (mi > 0 && (mi - 1) % 4 === 0) kids.unshift(el('print', { 'new-system': 'yes' }));
    for (const n of stream.filter((s) => s.pos >= start && s.pos < end)) {
      const label = sectionAt.get(n.pos);
      if (label) {
        kids.push(el('direction', { placement: 'above' }, [el('direction-type', {}, [el('rehearsal', {}, [label])])]));
      }
      const chord = chordsAt.get(n.pos);
      if (chord) kids.push(parseChord(chord));
      const t = TYPE_BY_SIXTEENTHS[n.dur];
      if (!t) throw new Error(`No note type for ${n.dur} sixteenths`);
      if (n.pos + n.dur > end) throw new Error('Note crosses a barline');
      kids.push(
        el('note', {}, [
          el('pitch', {}, [
            el('step', {}, [n.step]),
            ...(n.alter ? [el('alter', {}, [String(n.alter)])] : []),
            el('octave', {}, [String(n.octave)]),
          ]),
          el('duration', {}, [String(n.dur)]),
          el('voice', {}, ['1']),
          el('type', {}, [t.type]),
          ...Array.from({ length: t.dots }, () => el('dot')),
          el('stem', {}, [n.octave >= 5 || (n.octave === 4 && n.step === 'B') ? 'down' : 'up']),
          el('lyric', { number: '1' }, [el('syllabic', {}, [n.syllabic]), el('text', {}, [n.text])]),
        ])
      );
    }
    if (mi === measureStarts.length - 1) {
      kids.push(el('barline', { location: 'right' }, [el('bar-style', {}, ['light-heavy'])]));
    }
    return el('measure', { number: String(mi), ...(mi === 0 ? { implicit: 'yes' } : {}) }, kids);
  });

  const doc = el('score-partwise', { version: '4.0' }, [
    el('work', {}, [el('work-title', {}, ['O Tannenbaum'])]),
    el('identification', {}, [
      el('creator', { type: 'composer' }, ['Traditional melody']),
      el('creator', { type: 'lyricist' }, ['Practice lyrics (deliberately altered)']),
      el('encoding', {}, [
        el('software', {}, ['Caroloke practice edition generator']),
        el('encoding-date', {}, ['2025-12-01']),
      ]),
      el('miscellaneous', {}, [el('miscellaneous-field', { name: 'edition' }, ['Practice edition'])]),
    ]),
    el('part-list', {}, [
      el('score-part', { id: 'P1' }, [
        el('part-name', {}, ['Voice']),
        el('score-instrument', { id: 'P1-I1' }, [el('instrument-name', {}, ['Voice'])]),
        el('midi-instrument', { id: 'P1-I1' }, [el('midi-channel', {}, ['1']), el('midi-program', {}, ['54'])]),
      ]),
    ]),
    el('part', { id: 'P1' }, measures),
  ]);
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n' +
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n' +
    serializeXml(doc) +
    '\n'
  );
}

export function practiceBytes(): Uint8Array {
  return new TextEncoder().encode(buildPracticeMusicXml());
}
