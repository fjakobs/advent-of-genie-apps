/**
 * Normalized, written score. Positions and durations are exact rationals in quarter notes.
 * This model is what is on the page; it is never mutated by playback. See ../performance for
 * the compiled performance timeline and ../../audio for playback controls.
 */
import type { Rat } from '../core/rational';

export type Step = 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';
export type Syllabic = 'single' | 'begin' | 'middle' | 'end';

export interface Pitch {
  step: Step;
  /** Semitones: -1 flat, +1 sharp. */
  alter: number;
  octave: number;
}

/** Where a written element sits in the source, for linking back to the page. */
export interface SourceRegion {
  page: number;
  systemIndex: number;
  measureNumber: string;
  defaultX?: number;
  defaultY?: number;
}

export interface LyricMark {
  /** Verse number, 1-based, in the order printed. */
  verse: number;
  text: string;
  syllabic: Syllabic;
  /** A melisma extender line follows this syllable. */
  extend: boolean;
}

export interface WrittenNote {
  id: string;
  partId: string;
  measureIndex: number;
  staff: number;
  voice: string;
  /** Onset within the measure, quarter notes. */
  offset: Rat;
  duration: Rat;
  isRest: boolean;
  grace: boolean;
  /** Shares the onset of the previous note (MusicXML <chord/>). */
  chordWithPrevious: boolean;
  /** Notes sounding together in one voice share a chordId. */
  chordId: string;
  written?: Pitch;
  /** MIDI number of the sounding pitch after part transposition. */
  soundingMidi?: number;
  /** Unpitched percussion: MIDI percussion key if known. */
  percussionKey?: number;
  tieStart: boolean;
  tieStop: boolean;
  slurs: { type: 'start' | 'stop' | 'continue'; number: number }[];
  articulations: string[];
  /** 1–127, from the most recent dynamic marking. */
  velocity: number;
  lyrics: LyricMark[];
  region: SourceRegion;
}

export interface TempoMark {
  /** Position within the measure. */
  offset: Rat;
  /** Quarter notes per minute, used for timing. */
  qpm: number;
  /** Printed beat unit, preserved for display (e.g. dotted quarter = 60). */
  beatUnit?: { type: string; dots: number; perMinute: number };
  text?: string;
}

export interface Harmony {
  id: string;
  offset: Rat;
  root: { step: Step; alter: number };
  /** MusicXML kind value, e.g. major, minor, dominant. */
  kind: string;
  bass?: { step: Step; alter: number };
  /** Display text, e.g. "C7". */
  text: string;
}

export interface EndingMark {
  numbers: number[];
  type: 'start' | 'stop' | 'discontinue';
}

export interface MeasureInfo {
  index: number;
  number: string;
  /** Written start position from the top of the score, quarter notes. */
  start: Rat;
  duration: Rat;
  /** Pickup or other measure not counted in numbering. */
  implicit: boolean;
  time: { beats: number; beatType: number };
  keyFifths: number;
  repeatForward: boolean;
  repeatBackward?: { times: number };
  endings: EndingMark[];
  tempos: TempoMark[];
  harmonies: Harmony[];
  navigation: {
    segno?: boolean;
    coda?: boolean;
    dacapo?: boolean;
    dalsegno?: boolean;
    fine?: boolean;
    tocoda?: boolean;
  };
  region: SourceRegion;
}

export interface Part {
  id: string;
  name: string;
  /** Semitones from written to sounding pitch, including octave change. */
  transpose: number;
  isPercussion: boolean;
  midiProgram?: number;
  notes: WrittenNote[];
}

export interface ScoreSource {
  fileName: string;
  format: 'musicxml' | 'mxl';
  byteLength: number;
  /** Content hash of the original bytes. */
  hash: string;
  /** Immutable original MusicXML text. */
  xml: string;
}

export type Correction =
  | { version: number; kind: 'lyric'; noteId: string; verse: number; text: string; note?: string }
  | { version: number; kind: 'pitch'; noteId: string; pitch: Pitch; note?: string };

export interface Score {
  id: string;
  title: string;
  composer?: string;
  edition?: string;
  parts: Part[];
  measures: MeasureInfo[];
  source: Readonly<ScoreSource>;
  /** Versioned corrections applied on top of the immutable source, in order. */
  corrections: readonly Correction[];
  /** Highest correction version applied (0 = source as-is). */
  version: number;
}
