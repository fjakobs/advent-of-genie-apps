/** An empty staff read as a whole rest in 2/4 must not stretch the bar (the Joy to the World pause). */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadSong } from '../load';

const enc = new TextEncoder();

const score = (bassRest: string) => `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
<part id="P1">
${[1, 2, 3]
  .map(
    (n) => `<measure number="${n}">${n === 1 ? '<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>2</beats><beat-type>4</beat-type></time><staves>2</staves></attributes><sound tempo="60"/>' : ''}
  <note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
  <note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
  <backup><duration>8</duration></backup>
  ${bassRest}
</measure>`
  )
  .join('')}
</part></score-partwise>`;

describe('bar length', () => {
  it('a whole rest on an empty staff keeps a 2/4 bar at two beats', async () => {
    const song = await loadSong(enc.encode(score('<note><rest/><duration>16</duration><voice>5</voice><type>whole</type><staff>2</staff></note>')), 'bars.musicxml');
    expect(song.timeline.measures.map((m) => m.startSec)).toEqual([0, 2, 4]);
  });

  it('a real held note past the bar still lengthens it', async () => {
    const song = await loadSong(enc.encode(score('<note><pitch><step>C</step><octave>3</octave></pitch><duration>12</duration><voice>5</voice><type>half</type><dot/><staff>2</staff></note>')), 'bars.musicxml');
    expect(song.timeline.measures[1]?.startSec).toBeCloseTo(3, 2);
  });

  const scanned = '/workspace/app/.tmp/joy/joy.musicxml';
  it.runIf(existsSync(scanned))('the scanned Joy to the World plays both verses, a bar apart, without stops', async () => {
    const song = await loadSong(new Uint8Array(readFileSync(scanned)), 'joy.musicxml');
    const bar = (2 * 60) / 69;
    const ms = song.timeline.measures;
    for (const m of ms) expect(m.endSec - m.startSec).toBeCloseTo(bar, 2);
    expect(ms).toHaveLength(38);
    const verse2 = ms[19];
    expect(verse2?.pass).toBe(2);
    expect((verse2?.startSec ?? 0) - (ms[18]?.endSec ?? 0)).toBeCloseTo(bar, 2);
    const lines = song.timeline.phrases.map((p) => p.text);
    expect(lines.some((l) => /Sav/.test(l))).toBe(true);
  });
});
