/**
 * Compose in the browser: the score digest the arranger sees, and the realisation of a validated
 * plan into the same PerformanceTimeline + Arrangement the stage already renders and plays.
 * Karaoke timing is rebuilt from the arranged vocal events; phrase ids, lyric ids and sound-event
 * ids stay those of the original, so versions compare by source phrase and lyric order survives.
 */
import { rat, toNumber, ZERO, type Rat } from '../core/rational';
import type { Arrangement, ArrangedEvent, InstrumentKind, Seat, Track } from '../arrangement/arrange';
import { SEAT_NAMES, SEAT_SWAPS } from '../arrangement/arrange';
import type { Beat, ChordOccurrence, LyricOccurrence, MeasureOccurrence, PerformanceTimeline, Phrase, SoundEvent } from '../performance/timeline';
import type { LoadedSong } from '../load';
import { compilePlan, parseChord, type CompiledPlan } from '../../../../shared/compose/compile';
import { DIGEST_SCHEMA, ROLE_SEAT, type ArrangementPlan, type DigestNote, type MelodyPlacement, type ScoreDigest } from '../../../../shared/compose/plan';

const PC_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const QUAL: [number[], string][] = [
  [[0, 4, 7], ''],
  [[0, 3, 7], 'm'],
  [[0, 4, 7, 10], '7'],
  [[0, 4, 7, 11], 'maj7'],
  [[0, 3, 7, 10], 'm7'],
  [[0, 3, 6], 'dim'],
  [[0, 3, 6, 9], 'dim7'],
  [[0, 3, 6, 10], 'm7b5'],
  [[0, 4, 8], 'aug'],
  [[0, 5, 7], 'sus4'],
  [[0, 2, 7], 'sus2'],
  [[0, 4, 7, 9], '6'],
  [[0, 3, 7, 9], 'm6'],
];
const pcMod = (n: number) => ((n % 12) + 12) % 12;
/** A playable instrument id for a seat (the plan was validated against the same list). */
function toKind(id: string, seat: Seat): InstrumentKind {
  const swaps = SEAT_SWAPS[seat];
  return swaps.find((k) => k.kind === id)?.kind ?? swaps[0]?.kind ?? 'piano';
}

/** Quarters → exact rational on a 1/48 grid. */
const R = (q: number): Rat => rat(Math.round(q * 48), 48);
const num = (r: Rat) => toNumber(r);

export function chordSymbol(rootPc: number, pcs: number[], bassPc: number): string {
  const iv = [...new Set(pcs.map((p) => pcMod(p - rootPc)))].sort((a, b) => a - b);
  const q = QUAL.find(([s]) => s.length === iv.length && s.every((x, i) => x === iv[i]))?.[1] ?? (iv.includes(3) ? 'm' : '');
  const root = PC_NAMES[pcMod(rootPc)] ?? 'C';
  return bassPc !== rootPc ? `${root}${q}/${PC_NAMES[pcMod(bassPc)] ?? 'C'}` : `${root}${q}`;
}

/** The guide (sung line) events of an arrangement, in order. */
function guideEvents(song: LoadedSong): SoundEvent[] {
  const guide = song.arrangement.tracks.find((t) => t.seat === 'guide');
  const byId = new Map(song.timeline.events.map((e) => [e.id, e]));
  const out: SoundEvent[] = [];
  for (const g of guide?.events ?? []) {
    const e = g.sourceEventId ? byId.get(g.sourceEventId) : undefined;
    if (e) out.push(e);
  }
  return out.sort((a, b) => num(a.start) - num(b.start));
}

/**
 * Sung-note id for each lyric sound event. Hymn-style pages put the tune and the alto in one chord
 * on a shared staff, and a scan can hang the word on the lower chord note while the guide sings the
 * top one: such words move to the tune note struck at the same moment in the same part.
 */
function lyricEventAliases(song: LoadedSong, guide: readonly SoundEvent[]): (id: string) => string {
  const sung = new Set(guide.map((e) => e.id));
  const at = (e: SoundEvent, exact: boolean) => `${e.partId}|${exact ? `${e.staff}|${e.voice}|` : ''}${num(e.start)}`;
  const exact = new Map<string, string>();
  const loose = new Map<string, string>();
  for (const g of guide) {
    if (!exact.has(at(g, true))) exact.set(at(g, true), g.id);
    if (!loose.has(at(g, false))) loose.set(at(g, false), g.id);
  }
  const byId = new Map(song.timeline.events.map((e) => [e.id, e]));
  return (id) => {
    if (sung.has(id)) return id;
    const e = byId.get(id);
    return e ? (exact.get(at(e, true)) ?? loose.get(at(e, false)) ?? id) : id;
  };
}

/** What the arranger sees of the song. Built from the original (never a composed version). */
export function buildDigest(song: LoadedSong, title: string): ScoreDigest {
  const tl = song.timeline;
  const events = guideEvents(song);
  const alias = lyricEventAliases(song, events);
  const lyricStart = new Map<string, LyricOccurrence>();
  const lyricOf = new Map<string, LyricOccurrence>();
  for (const l of tl.lyrics) {
    const ids = l.soundEventIds.map(alias);
    const first = ids[0];
    if (first && !lyricStart.has(first)) lyricStart.set(first, l);
    for (const id of ids) if (!lyricOf.has(id) || id === first) lyricOf.set(id, l);
  }
  const downs = new Set(tl.beats.filter((b) => b.downbeat).map((b) => Math.round(num(b.q) * 48)));
  const melody: DigestNote[] = events.map((e) => {
    const start = lyricStart.get(e.id);
    const any = lyricOf.get(e.id);
    return {
      id: e.id,
      noteId: e.writtenNoteIds[0] ?? e.id,
      q: Math.round(num(e.start) * 1000) / 1000,
      dur: Math.round(num(e.duration) * 1000) / 1000,
      midi: e.midi,
      syl: start ? start.text.slice(0, 40) : null,
      cont: !start && !!any,
      phrase: any?.lineId ?? null,
      down: downs.has(Math.round(num(e.start) * 48)),
    };
  });
  const m0 = song.score.measures[0];
  const pickupQ = tl.pickupBeats * num(tl.beatQ);
  const chords =
    tl.chords.length > 0
      ? tl.chords.map((c) => ({ q: num(c.start), symbol: chordSymbol(c.rootPc, c.pcs, c.bassPc) }))
      : song.arrangement.chordTrack.map((c) => ({ q: secToQ(tl, c.t), symbol: parseChord(c.text) ? c.text : (PC_NAMES[c.rootPc] ?? 'C') }));
  return {
    schema: DIGEST_SCHEMA,
    title: title.slice(0, 160),
    meter: { beats: m0?.time.beats ?? 4, beatType: m0?.time.beatType ?? 4 },
    qpm: tl.tempo[0]?.qpm ?? 100,
    keyFifths: m0?.keyFifths ?? 0,
    pickupQ,
    totalQ: num(tl.totalQ),
    melody,
    phrases: tl.phrases.map((p) => ({ id: p.id, text: p.text.slice(0, 400), q: num(p.start), endQ: num(p.end) })),
    chords: dedupeChords(chords),
    range: { low: tl.range.min, high: tl.range.max },
  };
}

function dedupeChords(cs: { q: number; symbol: string }[]) {
  const out: { q: number; symbol: string }[] = [];
  for (const c of cs.sort((a, b) => a.q - b.q)) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.q - c.q) < 1e-6) last.symbol = c.symbol;
    else if (!last || last.symbol !== c.symbol) out.push({ q: Math.round(c.q * 1000) / 1000, symbol: c.symbol });
  }
  return out;
}

function secToQ(tl: PerformanceTimeline, sec: number): number {
  let seg = tl.tempo[0];
  for (const s of tl.tempo) if (s.startSec <= sec + 1e-9) seg = s;
  if (!seg) return 0;
  return num(seg.start) + ((sec - seg.startSec) * seg.qpm) / 60;
}

/** "Keep my singing rhythm": the melody placements of the original (or of a version). */
export function lockFromOriginal(digest: ScoreDigest): { melody: MelodyPlacement[]; qpm: number } {
  return { melody: digest.melody.map((n) => ({ id: n.id, q: n.q, dur: n.dur })), qpm: digest.qpm };
}

export interface Realised {
  compiled: CompiledPlan;
  song: LoadedSong;
}

/** Validate a plan against the original song and turn it into a playable song, or return the errors. */
export function realisePlan(
  original: LoadedSong,
  digest: ScoreDigest,
  plan: ArrangementPlan,
  lock: { melody: MelodyPlacement[]; qpm: number } | null
): { ok: true; value: Realised } | { ok: false; errors: string[] } {
  const compiled = compilePlan(digest, plan, { lock });
  if (!compiled.ok) return { ok: false, errors: compiled.errors };
  const qpm = lock ? lock.qpm : plan.qpm;
  const sec = (q: number) => (q * 60) / qpm;
  const tl0 = original.timeline;
  const alias = lyricEventAliases(original, guideEvents(original));

  // Vocal events at their arranged positions (same ids as the original).
  const byId = new Map(tl0.events.map((e) => [e.id, e]));
  const placed = new Map(compiled.melody.map((m) => [m.id, m]));
  const events: SoundEvent[] = [];
  for (const m of compiled.melody) {
    const e = byId.get(m.id);
    if (!e) continue;
    events.push({ ...e, start: R(m.aq), duration: R(m.adur), startSec: sec(m.aq), endSec: sec(m.aq + m.adur) });
  }
  const evStart = new Map(events.map((e) => [e.id, e]));

  // Lyrics and phrases from the arranged vocal events.
  const lyrics: LyricOccurrence[] = tl0.lyrics.map((l) => {
    const evs = l.soundEventIds.map((id) => evStart.get(alias(id))).filter((e): e is SoundEvent => !!e);
    if (evs.length === 0) return { ...l };
    const s = Math.min(...evs.map((e) => num(e.start)));
    const en = Math.max(...evs.map((e) => num(e.start) + num(e.duration)));
    return { ...l, start: R(s), end: R(en), startSec: sec(s), endSec: sec(en) };
  });
  const lyricById = new Map(lyrics.map((l) => [l.id, l]));
  const phrases: Phrase[] = tl0.phrases.map((p) => {
    const ls = p.lyricIds.map((id) => lyricById.get(id)).filter((l): l is LyricOccurrence => !!l);
    if (ls.length === 0) return { ...p };
    const s = Math.min(...ls.map((l) => num(l.start)));
    const en = Math.max(...ls.map((l) => num(l.end)));
    return { ...p, start: R(s), end: R(en), startSec: sec(s), endSec: sec(en) };
  });

  // Bars, beats, chords.
  const measures: MeasureOccurrence[] = compiled.bars.map((b, k) => ({
    occ: k,
    measureIndex: b.index,
    pass: 1,
    start: R(b.q),
    duration: R(b.len),
    startSec: sec(b.q),
    endSec: sec(b.q + b.len),
  }));
  const beatsPerBar = Math.round(compiled.barQ / compiled.beatQ);
  const beats: Beat[] = [];
  compiled.bars.forEach((b, k) => {
    const shift = b.index === 0 ? compiled.barQ - b.len : 0;
    for (let x = 0; x < compiled.barQ - 1e-6; x += compiled.beatQ) {
      const at = x - shift;
      if (at < -1e-6 || at >= b.len - 1e-6) continue;
      const q = b.q + at;
      const number = Math.round(x / compiled.beatQ) + 1;
      beats.push({ q: R(q), sec: sec(q), number, downbeat: number === 1, occ: k });
    }
  });
  const chords: ChordOccurrence[] = compiled.chords.map((c, i) => ({
    id: `plan:h${i}`,
    harmonyId: `plan:h${i}`,
    text: c.symbol,
    rootPc: c.rootPc,
    bassPc: c.bassPc,
    pcs: c.pcs,
    start: R(c.q),
    end: R(c.endQ),
    startSec: sec(c.q),
    endSec: sec(c.endQ),
  }));
  const pickupBeats = compiled.bars[0]?.index === 0 ? Math.round((compiled.bars[0]?.len ?? 0) / compiled.beatQ) : 0;
  const timeline: PerformanceTimeline = {
    ...tl0,
    scoreId: `${tl0.scoreId}~${plan.name}`,
    measures,
    notes: tl0.notes
      .filter((n) => n.soundEventId && placed.has(n.soundEventId))
      .map((n) => {
        const ev = n.soundEventId ? evStart.get(n.soundEventId) : undefined;
        return ev ? { ...n, start: ev.start, duration: ev.duration } : n;
      }),
    events,
    lyrics,
    phrases,
    chords,
    beats,
    tempo: [{ start: ZERO, qpm, startSec: 0 }],
    totalQ: R(compiled.totalQ),
    durationSec: sec(compiled.totalQ),
    beatsPerBar,
    beatQ: R(compiled.beatQ),
    pickupBeats,
    warnings: [],
  };

  // Tracks: the guide plays the arranged vocal line; every backing role has its own seat.
  const origGuide = original.arrangement.tracks.find((t) => t.seat === 'guide');
  const guide: Track = {
    seat: 'guide',
    name: SEAT_NAMES.guide,
    kind: origGuide?.kind ?? 'guideFlute',
    generated: false,
    level: origGuide?.level ?? 0.8,
    events: events.map((e) => ({ id: `a:${e.id}`, seat: 'guide', midi: e.midi, percussion: false, t: e.startSec, dur: Math.max(0.02, e.endSec - e.startSec), velocity: e.velocity, sourceEventId: e.id, generated: false })),
  };
  const LEVEL: Record<Seat, number> = { guide: 0.8, piano: 0.55, bass: 0.62, glock: 0.42, drum: 0.5, lead: 0.46, rhythm: 0.4, hand: 0.42 };
  // Strums: notes of one chord attack low→high on a downstroke and high→low on an upstroke, 7 ms apart.
  const strum = new Map<string, number[]>();
  for (const n of compiled.backing) {
    if (n.role !== 'rhythm' || n.perc) continue;
    const k = `${n.q}`;
    const list = strum.get(k) ?? [];
    list.push(n.midi);
    strum.set(k, list);
  }
  const strumOffset = (q: number, midi: number, tech: string | null): number => {
    const list = [...(strum.get(`${q}`) ?? [])].sort((a, b) => a - b);
    if (list.length < 2) return 0;
    const i = tech === 'up' ? list.length - 1 - list.indexOf(midi) : list.indexOf(midi);
    return Math.max(0, i) * 0.007;
  };
  const echoSec = sec(0.75);
  const tracks = new Map<Seat, Track>();
  compiled.backing.forEach((n, i) => {
    const seat: Seat = ROLE_SEAT[n.role];
    let t = tracks.get(seat);
    if (!t) {
      t = { seat, name: SEAT_NAMES[seat], kind: toKind(plan.instruments[n.role] ?? '', seat), generated: true, level: LEVEL[seat], events: [] };
      tracks.set(seat, t);
    }
    const off = n.role === 'rhythm' && !n.perc ? strumOffset(n.q, n.midi, n.tech) : 0;
    const ev: ArrangedEvent = { id: `c:${n.role}:${i}`, seat, midi: n.midi, percussion: n.perc, t: sec(n.q) + off, dur: Math.max(0.02, sec(n.dur) - off), velocity: n.vel, generated: true };
    if (n.tech) ev.tech = n.tech;
    if (n.tech === 'echo') ev.echo = echoSec;
    t.events.push(ev);
  });
  const order: Seat[] = ['piano', 'rhythm', 'bass', 'lead', 'glock', 'drum', 'hand'];
  const list = [...order.map((s) => tracks.get(s)).filter((t): t is Track => !!t), guide];
  for (const t of list) t.events.sort((a, b) => a.t - b.t || a.midi - b.midi);
  const arrangement: Arrangement = {
    scoreId: timeline.scoreId,
    mode: 'generated',
    melodyOnly: false,
    chordsDerived: false,
    tracks: list,
    chordTrack: chords.map((c) => ({ t: c.startSec, end: c.endSec, rootPc: c.rootPc, text: c.text })),
    sections: plan.sections.map((s) => ({
      name: s.name,
      start: sec(compiled.bars[s.fromBar]?.q ?? 0),
      end: sec((compiled.bars[s.toBar]?.q ?? compiled.totalQ) + (compiled.bars[s.toBar]?.len ?? 0)),
    })),
    duck: plan.feel?.duck ?? false,
    style: plan.name,
  };
  return { ok: true, value: { compiled, song: { ...original, timeline, arrangement } } };
}

/** A saved version's resolved events, so reopening needs no model and no re-derivation drift. */
export interface ResolvedEvents {
  schema: 'caroloke.events/1';
  totalSec: number;
  tracks: { seat: Seat; kind: InstrumentKind; level: number; events: [number, number, number, number, number][] }[];
  lyrics: [string, number, number][];
}

export function resolveEvents(song: LoadedSong): ResolvedEvents {
  const r3 = (x: number) => Math.round(x * 1000) / 1000;
  return {
    schema: 'caroloke.events/1',
    totalSec: r3(song.timeline.durationSec),
    tracks: song.arrangement.tracks.map((t) => ({
      seat: t.seat,
      kind: t.kind,
      level: t.level,
      events: t.events.map((e): [number, number, number, number, number] => [e.midi, r3(e.t), r3(e.dur), e.velocity, e.percussion ? 1 : 0]),
    })),
    lyrics: song.timeline.lyrics.map((l): [string, number, number] => [l.id, r3(l.startSec), r3(l.endSec)]),
  };
}

/** Same notes at the same times (to 1 ms): reopening reproduces the saved version exactly. */
export function sameEvents(a: ResolvedEvents, saved: unknown): boolean {
  if (!saved || typeof saved !== 'object' || !('tracks' in saved) || !('lyrics' in saved)) return false;
  return JSON.stringify(a.tracks) === JSON.stringify(saved.tracks) && JSON.stringify(a.lyrics) === JSON.stringify(saved.lyrics);
}
