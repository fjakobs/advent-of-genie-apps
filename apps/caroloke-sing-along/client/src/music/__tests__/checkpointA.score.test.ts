import { describe, expect, it } from 'vitest';
import { toNumber } from '../core/rational';
import { buildStoredZip } from '../core/mxl';
import { loadPracticeSong, loadSong } from '../load';
import { PRACTICE_EXPECTED_LINES, buildPracticeMusicXml } from '../practice/practiceEdition';
import { load, note, scoreXml } from './helpers';

const ms = (s: number) => Math.round(s * 1000);

describe('Checkpoint A — practice edition', () => {
  it('imports the generated MusicXML with the expected counts, length and range', async () => {
    const song = await loadPracticeSong();
    const { timeline: tl, score } = song;
    expect(score.edition).toBe('Practice edition');
    const melody = tl.events.filter((e) => e.partId === tl.melody.partId);
    expect(melody).toHaveLength(46);
    expect(tl.lyrics).toHaveLength(46);
    expect(toNumber(tl.totalQ)).toBe(36);
    expect(tl.durationSec).toBeCloseTo(22.5, 9);
    expect(tl.range).toEqual({ min: 60, max: 74 }); // C4–D5
  });

  it('places sections, first onsets and "wie" within 1 ms', async () => {
    const { timeline: tl } = await loadPracticeSong();
    const starts = tl.phrases.map((p) => p.startSec);
    expect(ms(starts[0] ?? -1)).toBe(0);
    expect(ms(starts[2] ?? -1)).toBe(7500);
    expect(ms(starts[4] ?? -1)).toBe(15000);
    const o = tl.lyrics[0]?.startSec ?? 0;
    const rel = tl.lyrics.slice(0, 4).map((l) => l.startSec - o);
    [0, 0.625, 1.09375, 1.25].forEach((t, i) => expect(Math.abs((rel[i] ?? 99) - t)).toBeLessThan(0.001));
    const wie = tl.lyrics.find((l) => l.text === 'wie');
    expect(Math.abs((wie?.startSec ?? 0) - o - 4.0625)).toBeLessThan(0.001);
  });

  it('displays the six lines in order with joined words', async () => {
    const { timeline: tl } = await loadPracticeSong();
    expect(tl.phrases.map((p) => p.text)).toEqual(PRACTICE_EXPECTED_LINES);
    expect(tl.chords.map((c) => c.text)).toEqual(['F', 'Dm', 'C7', 'F', 'Dm', 'Bb', 'C7', 'F', 'F', 'Dm', 'C7', 'F']);
  });

  it('imports compressed MXL through the same path', async () => {
    const xml = buildPracticeMusicXml();
    const container = `<?xml version="1.0"?><container><rootfiles><rootfile full-path="score.musicxml"/></rootfiles></container>`;
    const zip = buildStoredZip([
      { name: 'META-INF/container.xml', data: new TextEncoder().encode(container) },
      { name: 'score.musicxml', data: new TextEncoder().encode(xml) },
    ]);
    const song = await loadSong(zip, 'practice.mxl');
    expect(song.score.source.format).toBe('mxl');
    expect(song.timeline.lyrics).toHaveLength(46);
  });
});

describe('Checkpoint A — tempo, repeats, voices, ties', () => {
  const sixEight = (metronome: string, sound: string) =>
    scoreXml(`<measure number="1">
      <attributes><divisions>2</divisions><time><beats>6</beats><beat-type>8</beat-type></time></attributes>
      <direction><direction-type><metronome>${metronome}</metronome></direction-type>${sound}</direction>
      ${note('C', 4, 3, 'quarter', '<dot/>')}${note('D', 4, 3, 'quarter', '<dot/>')}
    </measure>`);

  it('6/8 at dotted quarter = 60 lasts 2 s; quarter = 60 lasts 3 s; printed unit kept', async () => {
    const a = await load(sixEight('<beat-unit>quarter</beat-unit><beat-unit-dot/><per-minute>60</per-minute>', ''));
    expect(a.timeline.durationSec).toBeCloseTo(2, 9);
    expect(a.score.measures[0]?.tempos[0]?.beatUnit).toEqual({ type: 'quarter', dots: 1, perMinute: 60 });
    const b = await load(sixEight('<beat-unit>quarter</beat-unit><per-minute>60</per-minute>', ''));
    expect(b.timeline.durationSec).toBeCloseTo(3, 9);
  });

  it('does not apply an equivalent <sound tempo> twice', async () => {
    // Dotted quarter = 60 is <sound tempo="90"> in quarter notes: one tempo, still 2 s.
    const a = await load(
      sixEight('<beat-unit>quarter</beat-unit><beat-unit-dot/><per-minute>60</per-minute>', '<sound tempo="90"/>')
    );
    expect(a.timeline.durationSec).toBeCloseTo(2, 9);
    expect(a.timeline.tempo).toHaveLength(1);
  });

  it('repeat with first and second endings: body, 1st, body, 2nd, stop', async () => {
    const attrs =
      '<attributes><divisions>1</divisions><time><beats>2</beats><beat-type>4</beat-type></time></attributes>';
    const xml = scoreXml(`
      <measure number="1"><barline location="left"><repeat direction="forward"/></barline>${attrs}${note('C', 4, 2, 'half')}</measure>
      <measure number="2"><barline location="left"><ending number="1" type="start"/></barline>${note('D', 4, 2, 'half')}<barline location="right"><ending number="1" type="stop"/><repeat direction="backward"/></barline></measure>
      <measure number="3"><barline location="left"><ending number="2" type="start"/></barline>${note('E', 4, 2, 'half')}<barline location="right"><ending number="2" type="discontinue"/></barline></measure>`);
    const { timeline: tl } = await load(xml);
    expect(tl.measures.map((m) => m.measureIndex)).toEqual([0, 1, 0, 2]);
    expect(tl.events.map((e) => e.midi)).toEqual([60, 62, 60, 64]);
    // Each performed occurrence points back to its written note.
    const occs = tl.notes.filter((n) => n.noteId === 'P1-m0-n0');
    expect(occs.map((o) => o.id)).toEqual(['P1-m0-n0@0', 'P1-m0-n0@2']);
  });

  it('two parallel voices and a three-note chord do not lengthen the bar', async () => {
    const v = (step: string, oct: number, dur: number, type: string, voice: number, chord = false) =>
      `<note>${chord ? '<chord/>' : ''}<pitch><step>${step}</step><octave>${oct}</octave></pitch><duration>${dur}</duration><voice>${voice}</voice><type>${type}</type></note>`;
    const xml = scoreXml(`<measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <sound tempo="60"/>
      ${v('C', 5, 2, 'half', 1)}${v('D', 5, 2, 'half', 1)}
      <backup><duration>4</duration></backup>
      ${v('C', 4, 4, 'whole', 2)}${v('E', 4, 4, 'whole', 2, true)}${v('G', 4, 4, 'whole', 2, true)}
    </measure>`);
    const { timeline: tl } = await load(xml);
    expect(toNumber(tl.totalQ)).toBe(4);
    expect(tl.durationSec).toBeCloseTo(4, 9);
    const chord = tl.events.filter((e) => e.startSec === 0 && e.voice === '2').map((e) => e.midi);
    expect(chord).toEqual([60, 64, 67]);
  });

  it('tie + melisma: three attacks, four beats, one continuous syllable', async () => {
    const ly = '<lyric number="1"><syllabic>single</syllabic><text>Gloo</text><extend/></lyric>';
    const xml = scoreXml(`<measure number="1">
      <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <sound tempo="60"/>
      ${note('G', 4, 4, 'half', `<tie type="start"/>${ly}<notations><tied type="start"/></notations>`)}
      ${note('G', 4, 2, 'quarter', '<tie type="stop"/><notations><tied type="stop"/></notations>')}
      ${note('A', 4, 1, 'eighth')}${note('B', 4, 1, 'eighth')}
    </measure>`);
    const { timeline: tl } = await load(xml);
    expect(tl.events).toHaveLength(3);
    expect(toNumber(tl.totalQ)).toBe(4);
    expect(tl.lyrics).toHaveLength(1);
    const l = tl.lyrics[0];
    expect(l?.noteIds).toHaveLength(4);
    expect(l?.soundEventIds).toHaveLength(3);
    expect(l?.startSec).toBe(0);
    expect(l?.endSec).toBeCloseTo(4, 9);
  });

  it('honors part transposition (written vs sounding)', async () => {
    const xml = scoreXml(`<measure number="1">
      <attributes><divisions>1</divisions><time><beats>1</beats><beat-type>4</beat-type></time><transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose></attributes>
      ${note('D', 4, 1, 'quarter')}</measure>`);
    const { score } = await load(xml);
    const n = score.parts[0]?.notes[0];
    expect(n?.written).toEqual({ step: 'D', alter: 0, octave: 4 });
    expect(n?.soundingMidi).toBe(60);
  });

  it('bounds repeat traversal', async () => {
    const { expandMeasureOrder } = await import('../performance/timeline');
    const { ZERO } = await import('../core/rational');
    const m = (i: number) => ({
      index: i,
      number: String(i),
      start: ZERO,
      duration: ZERO,
      implicit: false,
      time: { beats: 4, beatType: 4 },
      keyFifths: 0,
      repeatForward: false,
      repeatBackward: { times: 16 },
      endings: [],
      tempos: [],
      harmonies: [],
      navigation: {},
      region: { page: 1, systemIndex: 0, measureNumber: String(i) },
    });
    expect(() => expandMeasureOrder([m(0), m(1)], 10)).toThrow(RangeError);
  });

  it('rejects oversized files and corrupt XML', async () => {
    await expect(loadSong(new Uint8Array(6 * 1024 * 1024), 'big.musicxml')).rejects.toThrow(/5 MB/);
    await expect(load('<score-partwise><part-list>')).rejects.toThrow();
  });
});
