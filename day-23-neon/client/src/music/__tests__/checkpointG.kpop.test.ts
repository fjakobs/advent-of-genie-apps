/**
 * Checkpoint G: the built-in style arranger (K-pop, reggae, calypso, samba, waltz) on the practice
 * edition of O Tannenbaum. Timings are in quarters (q) and score seconds at the style's tempo.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadPracticeSong, type LoadedSong } from '../load';
import { buildDigest, realisePlan } from '../compose/realise';
import { compilePlan, type CompiledPlan } from '../../../../shared/compose/compile';
import { arrangeStyle, refitMelody } from '../../../../shared/compose/arranger';
import { ArrangementPlan, PERC_KEY, type ScoreDigest } from '../../../../shared/compose/plan';
import { STYLE_IDS, type StyleId } from '../../../../shared/compose/styles';

let song: LoadedSong;
let digest: ScoreDigest;
beforeAll(async () => {
  song = await loadPracticeSong();
  digest = buildDigest(song, 'O Tannenbaum');
});

const plan = (s: StyleId) => ArrangementPlan.parse(arrangeStyle(s, digest, null));
function compiled(s: StyleId): CompiledPlan {
  const c = compilePlan(digest, plan(s));
  if (!c.ok) throw new Error(c.errors.join('\n'));
  return c;
}
function realised(s: StyleId) {
  const r = realisePlan(song, digest, plan(s), null);
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return r.value;
}
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
/** Position inside a full bar (null for the pickup and the short final bar). */
function posIn(c: CompiledPlan, q: number): number | null {
  const bar = [...c.bars].reverse().find((b) => b.q <= q + 1e-6);
  if (!bar || !near(bar.len, c.barQ)) return null;
  return Math.round((q - bar.q) * 1000) / 1000;
}

// The sung rhythm in quarters: A (15 notes), B (16 notes), A′ = A.
const A = [1, 0.75, 0.25, 1.5, 1.5, 0.75, 0.25, 2, 1, 0.5, 0.5, 1.5, 1.5, 1, 2];
const B = [1, 1.5, 0.5, 1.5, 0.5, 0.75, 0.25, 2.5, 0.5, 0.5, 0.5, 2, 1, 0.75, 0.25, 2];

describe('K-pop · First Snow', () => {
  it('runs at 120 QPM in 4/4 with the downbeats at 0.5 s, 8.5 s and 16.5 s', () => {
    const p = plan('kpop');
    expect(p.qpm).toBe(120);
    expect(p.meter).toEqual({ beats: 4, beatType: 4 });
    const c = compiled('kpop');
    const sec = (q: number) => (q * 60) / p.qpm;
    const periodStarts = [1, 17, 33].map((q) => c.bars.find((b) => near(b.q, q)));
    expect(periodStarts.every(Boolean)).toBe(true);
    expect([1, 17, 33].map(sec)).toEqual([0.5, 8.5, 16.5]);
    expect(c.totalQ).toBe(48);
    expect(sec(c.totalQ)).toBe(24);
    // 75 % speed: 24 s / 0.75.
    expect(sec(c.totalQ) / 0.75).toBe(32);
  });

  it('keeps the sung rhythm A + B + A′ (46 notes) with every pickup on the last beat', () => {
    const c = compiled('kpop');
    const mel = [...c.melody].sort((a, b) => a.aq - b.aq);
    expect(mel).toHaveLength(46);
    expect(mel.map((m) => m.adur)).toEqual([...A, ...B, ...A]);
    expect([mel[0]?.aq, mel[15]?.aq, mel[31]?.aq]).toEqual([0, 16, 32]);
  });

  it('drops the band out before the chorus and brings everything back on the downbeat', () => {
    const c = compiled('kpop');
    // Nothing pitched sounds from q 31.5 to the chorus downbeat (q 33); no drums either.
    const inGap = c.backing.filter((b) => b.q < 33 - 1e-6 && b.q + b.dur > 31.5 + 1e-6);
    expect(inGap).toEqual([]);
    expect(c.breaks.some((b) => near(b.at, 31.5) && near(b.until, 33))).toBe(true);
    // Full band on q 33: chords, bass, kick, guitar and the hook pluck.
    const down = new Set<string>(c.backing.filter((b) => near(b.q, 33)).map((b) => b.role));
    for (const r of ['comp', 'bass', 'perc', 'rhythm']) expect(down.has(r)).toBe(true);
    expect(c.backing.some((b) => near(b.q, 33) && b.perc && b.midi === PERC_KEY.kick)).toBe(true);
    // The pickup into the chorus is sung alone.
    const pickup = c.melody.find((m) => near(m.aq, 32));
    expect(pickup).toBeDefined();
  });

  it('chorus is four-on-the-floor; the verse is not', () => {
    const c = compiled('kpop');
    const kicksAt = (from: number, to: number) =>
      c.backing.filter((b) => b.perc && b.midi === PERC_KEY.kick && b.q >= from && b.q < to).map((b) => posIn(c, b.q));
    const chorus = kicksAt(33, 45);
    for (const beat of [0, 1, 2, 3]) expect(chorus).toContain(beat);
    const verse = kicksAt(1, 17);
    expect(verse.filter((x) => x === 1).length).toBeLessThan(4);
  });

  it('the pre-chorus pad opens its filter and the voices change between sections', () => {
    const r = realised('kpop');
    const seats = new Set(r.song.arrangement.tracks.map((t) => t.seat));
    for (const s of ['guide', 'piano', 'bass', 'drum', 'lead', 'rhythm'] as const) expect(seats.has(s)).toBe(true);
    const pad = r.song.arrangement.tracks.find((t) => t.seat === 'piano');
    expect(pad?.kind).toBe('sawPad');
    expect(pad?.events.some((e) => e.tech === 'open' && e.t >= 8.5 - 1e-6 && e.t < 16.5)).toBe(true);
    expect(r.song.arrangement.tracks.find((t) => t.seat === 'bass')?.kind).toBe('danceBass');
    expect(r.song.arrangement.style).toMatch(/^K-Pop/);
    expect(r.song.arrangement.duck).toBe(true);
    expect(r.song.arrangement.sections?.map((s) => s.name)).toEqual(['Verse', 'Pre-chorus', 'Chorus']);
  });
});

describe('every style', () => {
  for (const s of STYLE_IDS) {
    it(`${s}: compiles, keeps the song and is the same every time`, () => {
      const a = plan(s);
      expect(JSON.stringify(arrangeStyle(s, digest, null))).toBe(JSON.stringify(arrangeStyle(s, digest, null)));
      const r = realised(s);
      const pitches = (x: LoadedSong) => x.timeline.events.map((e) => `${e.id}:${e.midi}`).sort();
      expect(pitches(r.song)).toEqual(pitches(song));
      expect(a.sections.length).toBeGreaterThanOrEqual(3);
      // No backing note is struck while it would sit in unison with a sung attack in the lead.
      const mel = r.compiled.melody;
      for (const n of r.compiled.backing.filter((b) => b.role === 'hook')) {
        expect(mel.some((m) => near(m.aq, n.q) && m.midi === n.midi)).toBe(false);
      }
    });

    it(`${s}: "keep my singing rhythm" keeps every sung note where it was`, () => {
      const lock = { melody: digest.melody.map((n) => ({ id: n.id, q: n.q, dur: n.dur })), qpm: digest.qpm };
      const p = ArrangementPlan.parse(arrangeStyle(s, digest, lock));
      const c = compilePlan(digest, p, { lock });
      expect(c.errors).toEqual([]);
      const byId = new Map(c.melody.map((m) => [m.id, m]));
      for (const n of digest.melody) {
        expect(byId.get(n.id)?.aq).toBeCloseTo(n.q, 6);
      }
    });
  }

  it('reggae: one-drop (kick and rim together on beat 3, never on beat 1) and offbeat upstrokes', () => {
    const c = compiled('reggae');
    const kicks = c.backing.filter((b) => b.perc && b.midi === PERC_KEY.kick).map((b) => posIn(c, b.q)).filter((x) => x !== null);
    expect(kicks.length).toBeGreaterThan(8);
    expect(kicks.every((x) => x === 2)).toBe(true);
    const rims = new Set(c.backing.filter((b) => b.perc && b.midi === PERC_KEY.rim).map((b) => posIn(c, b.q)));
    expect(rims.has(2)).toBe(true);
    const ups = c.backing.filter((b) => b.role === 'rhythm' && b.tech === 'up');
    expect(ups.length).toBeGreaterThan(8);
    expect(ups.every((b) => near((posIn(c, b.q) ?? 0.5) % 1, 0.5))).toBe(true);
  });

  it('samba: 2/4 with the high muted surdo on 1 and the low open surdo on 2', () => {
    const p = plan('samba');
    expect(p.meter).toEqual({ beats: 2, beatType: 4 });
    const c = compiled('samba');
    const at = (key: number) => new Set(c.backing.filter((b) => b.perc && b.midi === key).map((b) => posIn(c, b.q)).filter((x) => x !== null));
    expect([...at(PERC_KEY.surdoHigh)]).toEqual([0]);
    expect([...at(PERC_KEY.surdoLow)]).toEqual([1]);
    expect(c.backing.some((b) => b.role === 'hand' && b.midi === PERC_KEY.ganza)).toBe(true);
  });

  it('waltz: 3/4, pizzicato cello on 1, detached violas on 2 and 3, violins answering', () => {
    const p = plan('waltz');
    expect(p.meter).toEqual({ beats: 3, beatType: 4 });
    const c = compiled('waltz');
    const bassPos = new Set(c.backing.filter((b) => b.role === 'bass' && b.tech === 'pizz').map((b) => posIn(c, b.q)).filter((x) => x !== null));
    expect([...bassPos]).toEqual([0]);
    const violas = new Set(c.backing.filter((b) => b.role === 'rhythm').map((b) => posIn(c, b.q)).filter((x) => x !== null));
    expect([...violas].sort()).toEqual([1, 2]);
    expect(c.backing.some((b) => b.role === 'hook' && b.tech === 'arco')).toBe(true);
  });

  it('calypso: steelpan, congas and cowbell', () => {
    const c = compiled('calypso');
    expect(plan('calypso').instruments.hook).toBe('steelpan');
    const hand = new Set(c.backing.filter((b) => b.role === 'hand').map((b) => b.midi));
    expect(hand.has(PERC_KEY.congaHigh) || hand.has(PERC_KEY.congaLow)).toBe(true);
    expect(hand.has(PERC_KEY.cowbell)).toBe(true);
  });

  it('jazz: walking bass on every beat, swung ride, seventh-chord comping', () => {
    const p = plan('jazz');
    expect(p.qpm).toBe(120);
    expect(p.meter).toEqual({ beats: 4, beatType: 4 });
    const c = compiled('jazz');
    const bassPos = new Set(c.backing.filter((b) => b.role === 'bass').map((b) => posIn(c, b.q)).filter((x) => x !== null));
    for (const beat of [0, 1, 2, 3]) expect(bassPos.has(beat)).toBe(true);
    const ridePos = new Set(c.backing.filter((b) => b.role === 'perc' && b.midi === PERC_KEY.hat).map((b) => posIn(c, b.q)).filter((x) => x !== null));
    expect(ridePos.has(1.667)).toBe(true);
    expect(ridePos.has(1.5)).toBe(false);
    expect(c.backing.some((b) => b.role === 'rhythm')).toBe(true);
  });

  it('the refit maps each sung note to exactly one placement', () => {
    const r = refitMelody(digest, 3, () => 'plain');
    expect(r.melody).toHaveLength(digest.melody.length);
    expect(new Set(r.melody.map((m) => m.id)).size).toBe(digest.melody.length);
  });
});
