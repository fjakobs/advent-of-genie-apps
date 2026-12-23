import { describe, expect, it } from 'vitest';
import type { ReadEvent, SystemReading } from '../recognition/schema';
import { buildMusicXml } from '../recognition/toMusicXml';
import { fitProblem, melodySlots, numberStanzas, printedVerses, withStanzas } from '../recognition/stanzas';

const ev = (pitch: string, lyrics: [string, string][]): ReadEvent => ({
  rest: false,
  pitches: [pitch],
  type: 'quarter',
  dots: 0,
  tuplet: null,
  grace: false,
  tieStart: false,
  tieStop: false,
  fermata: false,
  dynamic: null,
  lyrics: lyrics.map(([v, text]) => ({ verse: Number(v), text, syllabic: 'single' as const, extend: false })),
  uncertain: false,
});

const reading = (): SystemReading => ({
  staves: [{ staff: 1, clef: 'treble' }, { staff: 2, clef: 'bass' }],
  keyFifths: 0,
  time: { beats: 2, beatType: 4 },
  issues: [],
  measures: [
    {
      x0: 0, x1: 0.5, pickup: false, keyFifths: null, time: null, tempoText: null, tempoPrinted: null,
      repeatStart: false, repeatEnd: false, endingNumber: null, ritardando: false, aTempo: false, finalBarline: false,
      voices: [
        { staff: 1, voice: 1, events: [ev('D5', [['1', 'Joy'], ['2', 'Joy']]), ev('C#5', [['1', 'to'], ['2', 'to']])] },
        { staff: 2, voice: 1, events: [ev('D3', []), ev('A2', [])] },
      ],
    },
  ],
});

describe('verses printed below the music', () => {
  it('finds the sung slots and the verses under the staves', () => {
    const r = [reading()];
    expect(melodySlots(r)).toHaveLength(2);
    expect(printedVerses(r)).toBe(2);
  });

  it('numbers stanzas after the printed ones and skips duplicates', () => {
    expect(numberStanzas([{ number: 3, text: 'No more' }, { number: null, text: 'He rules' }, { number: 2, text: 'dup' }], 2)).toEqual([
      { verse: 3, text: 'No more' },
      { verse: 4, text: 'He rules' },
    ]);
  });

  it('rejects a fit with the wrong count or changed words', () => {
    expect(fitProblem([{ text: 'No', syllabic: 'single' }], 2, 'No more')).toMatch(/1 syllables for 2/);
    expect(fitProblem([{ text: 'No', syllabic: 'single' }, { text: 'less', syllabic: 'single' }], 2, 'No more')).toMatch(/not in the printed/);
    expect(fitProblem([{ text: 'more', syllabic: 'single' }, { text: 'No', syllabic: 'single' }], 2, 'No more')).toMatch(/reorders/);
    expect(fitProblem([{ text: 'No', syllabic: 'single' }, { text: 'more,', syllabic: 'single' }], 2, 'No more,')).toBeNull();
  });

  it('lets a verse repeat its refrain words like the verses under the notes', () => {
    const syl = (t: string, s: 'single' | 'begin' | 'end' = 'single') => ({ text: t, syllabic: s });
    const fit = [syl('Far'), syl('as'), syl('the'), syl('curse'), syl('is'), syl('found,'), syl('far'), syl('as'), syl('found.')];
    expect(fitProblem(fit, 9, 'Far as the curse is found.')).toBeNull();
    expect(fitProblem([syl('right', 'begin'), syl('eous', 'end'), syl(''), syl('ev‿ry')], 4, 'righteous ev’ry')).toBeNull();
  });

  it('adds fitted verses as lyrics on the tune only, in the MusicXML', () => {
    const r = [reading()];
    const out = withStanzas(r, [{ verse: 3, syllables: [{ text: 'No', syllabic: 'single' }, { text: 'more', syllabic: 'single' }] }]);
    expect(r[0]?.measures[0]?.voices[0]?.events[0]?.lyrics).toHaveLength(2);
    const xml = buildMusicXml('T', out.map((reading) => ({ page: 0, systemIndex: 0, box: { x: 0, y: 0, w: 1, h: 1 }, reading })), { kind: 'suggested', qpm: 69, text: null, beatUnit: null }).xml;
    expect(xml).toContain('<lyric number="3"><syllabic>single</syllabic><text>No</text>');
    expect(xml.match(/number="3"/g)).toHaveLength(2);
  });
});
