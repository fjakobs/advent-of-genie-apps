/**
 * Validated readings → MusicXML 4.0 partwise. The client normalises the result through the
 * existing score compiler (importScoreFile), exactly like an uploaded MusicXML file.
 */
import type { Box, ReadEvent, ReadMeasure, SystemReading } from './schema';
import { eventTicks, parsePitch, TPQ } from './music';

export interface PlacedSystem {
  page: number;
  systemIndex: number;
  /** Box on the page (normalised to the prepared page). */
  box: Box;
  reading: SystemReading;
}

export interface TempoDecision {
  kind: 'printed' | 'suggested';
  /** Quarter notes per minute. */
  qpm: number;
  text: string | null;
  beatUnit: { type: 'half' | 'quarter' | 'eighth'; dotted: boolean; perMinute: number } | null;
}

export interface MeasureLocation {
  index: number;
  page: number;
  systemIndex: number;
  /** Measure box on its page, normalised. */
  box: Box;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const CLEF: Record<string, string> = {
  treble: '<sign>G</sign><line>2</line>',
  treble8vb: '<sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change>',
  bass: '<sign>F</sign><line>4</line>',
  alto: '<sign>C</sign><line>3</line>',
  tenor: '<sign>C</sign><line>4</line>',
  other: '<sign>G</sign><line>2</line>',
};

export function buildMusicXml(title: string, systems: PlacedSystem[], tempo: TempoDecision): { xml: string; measures: MeasureLocation[] } {
  const staffCount = Math.max(1, ...systems.map((s) => Math.max(s.reading.staves.length, ...s.reading.measures.flatMap((m) => m.voices.map((v) => v.staff)))));
  const out: string[] = [];
  const locs: MeasureLocation[] = [];
  let key: number | null = null;
  let time: { beats: number; beatType: number } | null = null;
  let clefs = new Map<number, string>();
  let index = 0;
  let number = 1;
  let prevPage = systems[0]?.page ?? 0;

  systems.forEach((sys, si) => {
    sys.reading.measures.forEach((m, mi) => {
      const isPickup = index === 0 && m.pickup;
      const mNumber = isPickup ? '0' : String(number);
      out.push(`<measure number="${mNumber}"${isPickup ? ' implicit="yes"' : ''}>`);
      if (mi === 0 && si > 0) out.push(`<print${sys.page !== prevPage ? ' new-page="yes"' : ' new-system="yes"'}/>`);
      prevPage = sys.page;
      if (m.repeatStart) out.push('<barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>');
      if (m.endingNumber !== null) out.push(`<barline location="left"><ending number="${m.endingNumber}" type="start"/></barline>`);

      const wantKey = m.keyFifths ?? (mi === 0 ? sys.reading.keyFifths : null);
      const wantTime = m.time ?? (mi === 0 ? sys.reading.time : null);
      const attrs: string[] = [];
      if (index === 0) attrs.push(`<divisions>${TPQ}</divisions>`);
      if (wantKey !== null && wantKey !== key) {
        attrs.push(`<key><fifths>${wantKey}</fifths></key>`);
        key = wantKey;
      } else if (index === 0) {
        attrs.push(`<key><fifths>${key ?? 0}</fifths></key>`);
        key = key ?? 0;
      }
      if (wantTime && (!time || wantTime.beats !== time.beats || wantTime.beatType !== time.beatType)) {
        attrs.push(`<time><beats>${wantTime.beats}</beats><beat-type>${wantTime.beatType}</beat-type></time>`);
        time = wantTime;
      } else if (index === 0) {
        attrs.push('<time><beats>4</beats><beat-type>4</beat-type></time>');
        time = { beats: 4, beatType: 4 };
      }
      if (index === 0) attrs.push(`<staves>${staffCount}</staves>`);
      if (mi === 0) {
        const next = new Map<number, string>();
        for (const s of sys.reading.staves) next.set(s.staff, s.clef);
        for (let s = 1; s <= staffCount; s++) {
          const c = next.get(s) ?? clefs.get(s) ?? (s === 1 ? 'treble' : 'bass');
          if (clefs.get(s) !== c || index === 0) attrs.push(`<clef number="${s}">${CLEF[c] ?? CLEF.treble}</clef>`);
          next.set(s, c);
        }
        clefs = next;
      }
      if (attrs.length) out.push(`<attributes>${attrs.join('')}</attributes>`);

      if (index === 0) out.push(tempoDirection(tempo));
      else if (m.tempoPrinted || m.tempoText) out.push(innerTempo(m));
      if (m.ritardando) out.push('<direction placement="above"><direction-type><words>rit.</words></direction-type></direction>');
      if (m.aTempo) out.push(`<direction placement="above"><direction-type><words>a tempo</words></direction-type><sound tempo="${tempo.qpm}"/></direction>`);

      const voices = [...m.voices].sort((a, b) => a.staff - b.staff || a.voice - b.voice);
      const barTicks = time ? Math.round((TPQ * time.beats * 4) / time.beatType) : 0;
      voices.forEach((v, vi) => {
        let total = 0;
        const voiceId = String((v.staff - 1) * 4 + v.voice);
        // An empty staff is one full-bar rest, whatever rest symbol was read (a whole rest in 2/4
        // would otherwise make the bar twice as long and stop the music).
        const restsOnly = v.events.length > 0 && v.events.every((e) => e.rest || e.pitches.length === 0);
        const readTicks = v.events.reduce((t, e) => t + eventTicks(e), 0);
        if (restsOnly && !isPickup && barTicks > 0 && readTicks > barTicks) {
          out.push(`<note><rest measure="yes"/><duration>${barTicks}</duration><voice>${voiceId}</voice><staff>${v.staff}</staff></note>`);
          if (vi < voices.length - 1) out.push(`<backup><duration>${barTicks}</duration></backup>`);
          return;
        }
        for (const e of v.events) {
          if (e.dynamic) out.push(`<direction placement="below"><direction-type><dynamics><${dyn(e.dynamic)}/></dynamics></direction-type><staff>${v.staff}</staff></direction>`);
          out.push(...eventXml(e, voiceId, v.staff));
          total += eventTicks(e);
        }
        if (vi < voices.length - 1 && total > 0) out.push(`<backup><duration>${total}</duration></backup>`);
      });

      if (m.endingNumber !== null) out.push(`<barline location="right"><ending number="${m.endingNumber}" type="stop"/></barline>`);
      if (m.repeatEnd) out.push('<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>');
      else if (m.finalBarline) out.push('<barline location="right"><bar-style>light-heavy</bar-style></barline>');
      out.push('</measure>');

      locs.push({ index, page: sys.page, systemIndex: sys.systemIndex, box: measureBox(sys.box, m) });
      index++;
      if (!isPickup) number++;
    });
  });

  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n' +
    `<score-partwise version="4.0"><work><work-title>${esc(title)}</work-title></work>` +
    '<identification><encoding><software>MerryMix Read music</software></encoding></identification>' +
    `<part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>` +
    `<part id="P1">${out.join('')}</part></score-partwise>`;
  return { xml, measures: locs };
}

function measureBox(sys: Box, m: ReadMeasure): Box {
  const x0 = Math.max(0, Math.min(1, m.x0));
  const x1 = Math.max(x0 + 0.01, Math.min(1, m.x1));
  return { x: sys.x + x0 * sys.w, y: sys.y, w: (x1 - x0) * sys.w, h: sys.h };
}

function tempoDirection(t: TempoDecision): string {
  const words = t.kind === 'suggested' ? `Suggested${t.text ? ` (${t.text})` : ''}` : t.text;
  const metro = t.kind === 'printed' && t.beatUnit
    ? `<direction-type><metronome><beat-unit>${t.beatUnit.type}</beat-unit>${t.beatUnit.dotted ? '<beat-unit-dot/>' : ''}<per-minute>${t.beatUnit.perMinute}</per-minute></metronome></direction-type>`
    : '';
  return `<direction placement="above">${words ? `<direction-type><words>${esc(words)}</words></direction-type>` : ''}${metro}<sound tempo="${Math.round(t.qpm * 1000) / 1000}"/></direction>`;
}

function innerTempo(m: ReadMeasure): string {
  const p = m.tempoPrinted;
  const qpm = p ? printedQpm(p) : null;
  const words = m.tempoText ? `<direction-type><words>${esc(m.tempoText)}</words></direction-type>` : '';
  const metro = p ? `<direction-type><metronome><beat-unit>${p.beatUnit}</beat-unit>${p.dotted ? '<beat-unit-dot/>' : ''}<per-minute>${p.perMinute}</per-minute></metronome></direction-type>` : '';
  return `<direction placement="above">${words}${metro}${qpm ? `<sound tempo="${qpm}"/>` : ''}</direction>`;
}

export function printedQpm(p: { beatUnit: 'half' | 'quarter' | 'eighth'; dotted: boolean; perMinute: number }): number {
  const base = p.beatUnit === 'half' ? 2 : p.beatUnit === 'quarter' ? 1 : 0.5;
  return Math.round(p.perMinute * base * (p.dotted ? 1.5 : 1) * 1000) / 1000;
}

const DYN = new Set(['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff', 'sf', 'sfz', 'fp']);
const dyn = (d: string) => (DYN.has(d.trim()) ? d.trim() : 'mf');

function eventXml(e: ReadEvent, voice: string, staff: number): string[] {
  const ticks = eventTicks(e);
  const type = `<type>${e.type}</type>${'<dot/>'.repeat(e.dots)}`;
  const tm = e.tuplet ? `<time-modification><actual-notes>${e.tuplet.actual}</actual-notes><normal-notes>${e.tuplet.normal}</normal-notes></time-modification>` : '';
  if (e.rest || e.pitches.length === 0) {
    return [`<note><rest/><duration>${ticks}</duration><voice>${voice}</voice>${type}${tm}<staff>${staff}</staff>${e.fermata ? '<notations><fermata/></notations>' : ''}</note>`];
  }
  const pitches = e.pitches.map(parsePitch).filter((p): p is NonNullable<typeof p> => p !== null);
  return pitches.map((p, i) => {
    const ties = `${e.tieStop ? '<tie type="stop"/>' : ''}${e.tieStart ? '<tie type="start"/>' : ''}`;
    const notations: string[] = [];
    if (e.tieStop) notations.push('<tied type="stop"/>');
    if (e.tieStart) notations.push('<tied type="start"/>');
    if (e.fermata && i === 0) notations.push('<fermata/>');
    const lyrics =
      i === 0
        ? e.lyrics
            .filter((l) => l.text.trim())
            .map((l) => `<lyric number="${l.verse}"><syllabic>${l.syllabic}</syllabic><text>${esc(l.text.trim())}</text>${l.extend ? '<extend/>' : ''}</lyric>`)
            .join('')
        : '';
    return (
      `<note>${e.grace ? '<grace/>' : ''}${i > 0 ? '<chord/>' : ''}<pitch><step>${p.step}</step>${p.alter ? `<alter>${p.alter}</alter>` : ''}<octave>${p.octave}</octave></pitch>` +
      `${e.grace ? '' : `<duration>${ticks}</duration>`}${ties}<voice>${voice}</voice>${type}${tm}<staff>${staff}</staff>` +
      `${notations.length ? `<notations>${notations.join('')}</notations>` : ''}${lyrics}</note>`
    );
  });
}
