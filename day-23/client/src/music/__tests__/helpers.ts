import { loadSong } from '../load';

/** Wraps measures into a minimal single-part partwise MusicXML document. */
export function scoreXml(measures: string, parts?: { id: string; name: string; body: string }[]): string {
  const list = parts ?? [{ id: 'P1', name: 'Voice', body: measures }];
  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>${list.map((p) => `<score-part id="${p.id}"><part-name>${p.name}</part-name></score-part>`).join('')}</part-list>
  ${list.map((p) => `<part id="${p.id}">${p.body}</part>`).join('\n')}
</score-partwise>`;
}

export const note = (step: string, octave: number, dur: number, type: string, extra = '') =>
  `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${dur}</duration><voice>1</voice><type>${type}</type>${extra}</note>`;

export const load = (xml: string, name = 'test.musicxml') => loadSong(new TextEncoder().encode(xml), name);
