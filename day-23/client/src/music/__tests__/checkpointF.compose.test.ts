/**
 * Checkpoint F — Compose. The three fixture plans are real `music.arrange` outputs for the
 * practice edition (gpt-6-3-astra, high effort, first attempt). They must compile, keep the sung
 * line intact, and actually sound like the style the button promises.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadPracticeSong, type LoadedSong } from '../load';
import { buildDigest, realisePlan, resolveEvents, sameEvents } from '../compose/realise';
import { compilePlan, type CompiledPlan } from '../../../../shared/compose/compile';
import { ArrangementPlan, PERC_KEY, ScoreDigest } from '../../../../shared/compose/plan';
import reggaeJson from './fixtures/compose-reggae.json';
import sambaJson from './fixtures/compose-samba.json';
import waltzJson from './fixtures/compose-waltz.json';

const reggae = ArrangementPlan.parse(reggaeJson);
const samba = ArrangementPlan.parse(sambaJson);
const waltz = ArrangementPlan.parse(waltzJson);

let song: LoadedSong;
let digest: ScoreDigest;
beforeAll(async () => {
  song = await loadPracticeSong();
  digest = buildDigest(song, 'O Tannenbaum');
});

/** Position inside the bar (quarters from the bar's downbeat). */
function posInBar(c: CompiledPlan, q: number): { pos: number; full: boolean } {
  const bar = [...c.bars].reverse().find((b) => b.q <= q + 1e-6) ?? c.bars[0];
  if (!bar) return { pos: q, full: false };
  const shift = bar.index === 0 && bar.len < c.barQ ? c.barQ - bar.len : 0;
  return { pos: Math.round((q - bar.q + shift) * 1000) / 1000, full: Math.abs(bar.len - c.barQ) < 1e-6 };
}

function realise(plan: ArrangementPlan) {
  const r = realisePlan(song, digest, plan, null);
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return r.value;
}

describe('every style keeps the song', () => {
  for (const plan of [reggae, samba, waltz]) {
    it(`${plan.name}: same pitches, same lyric order, same phrases`, () => {
      const { song: out } = realise(plan);
      const pitches = (s: LoadedSong) => s.timeline.events.map((e) => `${e.id}:${e.midi}`).sort();
      expect(pitches(out)).toEqual(pitches(song));
      const sung = (s: LoadedSong) =>
        [...s.timeline.lyrics].sort((a, b) => a.startSec - b.startSec || a.id.localeCompare(b.id)).map((l) => l.text);
      expect(sung(out)).toEqual(sung(song));
      expect(out.timeline.phrases.map((p) => p.id)).toEqual(song.timeline.phrases.map((p) => p.id));
      for (const p of out.timeline.phrases) expect(p.endSec).toBeGreaterThan(p.startSec);
    });

    it(`${plan.name}: no vocal collisions and every backing note inside the song`, () => {
      const { compiled } = realise(plan);
      const mel = [...compiled.melody].sort((a, b) => a.aq - b.aq);
      for (let i = 1; i < mel.length; i++) {
        const prev = mel[i - 1];
        const cur = mel[i];
        if (prev && cur) expect(cur.aq).toBeGreaterThanOrEqual(prev.aq + prev.adur - 1e-6);
      }
      for (const n of compiled.backing) {
        expect(n.q).toBeGreaterThanOrEqual(-1e-6);
        expect(n.q).toBeLessThan(compiled.totalQ + 1e-6);
      }
    });

    it(`${plan.name}: saved events replay identically`, () => {
      const a = resolveEvents(realise(plan).song);
      const b = resolveEvents(realise(ArrangementPlan.parse(JSON.parse(JSON.stringify(plan)))).song);
      expect(sameEvents(a, b)).toBe(true);
    });
  }
});

describe('Reggae · 4/4 · ~82', () => {
  it('has the meter and tempo', () => {
    const { song: out } = realise(reggae);
    expect(out.timeline.beatsPerBar).toBe(4);
    expect(out.timeline.tempo[0]?.qpm).toBeGreaterThanOrEqual(76);
    expect(out.timeline.tempo[0]?.qpm).toBeLessThanOrEqual(88);
  });
  it('damped chords sit on the offbeats', () => {
    const { compiled } = realise(reggae);
    const comp = compiled.backing.filter((n) => n.role === 'comp');
    expect(comp.length).toBeGreaterThan(20);
    const off = comp.filter((n) => posInBar(compiled, n.q).pos % 1 === 0.5);
    expect(off.length / comp.length).toBeGreaterThan(0.8);
    expect(Math.max(...comp.map((n) => n.dur))).toBeLessThanOrEqual(0.5);
  });
  it('one-drop: kick and rim together on beat 3, no kick on beat 1', () => {
    const { compiled } = realise(reggae);
    const perc = compiled.backing.filter((n) => n.perc);
    const at = (key: number, pos: number) =>
      perc.filter((n) => n.midi === key && posInBar(compiled, n.q).full && posInBar(compiled, n.q).pos === pos).length;
    const fullBars = compiled.bars.filter((b) => Math.abs(b.len - compiled.barQ) < 1e-6).length;
    expect(at(PERC_KEY.kick, 2)).toBeGreaterThanOrEqual(fullBars - 2);
    expect(at(PERC_KEY.rim, 2) + at(PERC_KEY.snare, 2)).toBeGreaterThanOrEqual(fullBars - 2);
    expect(at(PERC_KEY.kick, 0)).toBeLessThanOrEqual(1);
  });
  it('bass is spacious (fewer notes than comp)', () => {
    const { compiled } = realise(reggae);
    const bass = compiled.backing.filter((n) => n.role === 'bass').length;
    const comp = compiled.backing.filter((n) => n.role === 'comp').length;
    expect(bass).toBeGreaterThan(0);
    expect(bass).toBeLessThan(comp);
  });
});

describe('Samba · 2/4 · ~104', () => {
  it('has the meter and tempo', () => {
    const { song: out } = realise(samba);
    expect(out.timeline.beatsPerBar).toBe(2);
    expect(out.timeline.tempo[0]?.qpm).toBeGreaterThanOrEqual(96);
    expect(out.timeline.tempo[0]?.qpm).toBeLessThanOrEqual(112);
  });
  it('alternating surdo: high on 1, low on 2', () => {
    const { compiled } = realise(samba);
    const perc = compiled.backing.filter((n) => n.perc && posInBar(compiled, n.q).full);
    const hi = perc.filter((n) => n.midi === PERC_KEY.surdoHigh);
    const lo = perc.filter((n) => n.midi === PERC_KEY.surdoLow);
    expect(hi.length).toBeGreaterThan(4);
    expect(lo.length).toBeGreaterThan(4);
    expect(hi.filter((n) => posInBar(compiled, n.q).pos === 0).length / hi.length).toBeGreaterThan(0.8);
    expect(lo.filter((n) => posInBar(compiled, n.q).pos === 1).length / lo.length).toBeGreaterThan(0.8);
  });
  it('interlocking shaker and tamborim, syncopated comping', () => {
    const { compiled } = realise(samba);
    const shaker = compiled.backing.filter((n) => n.perc && n.midi === PERC_KEY.shaker);
    const tam = compiled.backing.filter((n) => n.perc && n.midi === PERC_KEY.tamborim);
    expect(shaker.length).toBeGreaterThan(tam.length);
    expect(tam.length).toBeGreaterThan(4);
    const comp = compiled.backing.filter((n) => n.role === 'comp');
    const synco = comp.filter((n) => posInBar(compiled, n.q).pos % 1 !== 0);
    expect(synco.length / comp.length).toBeGreaterThan(0.3);
  });
});

describe('Viennese waltz · 3/4 · ~144', () => {
  it('has the meter and tempo', () => {
    const { song: out } = realise(waltz);
    expect(out.timeline.beatsPerBar).toBe(3);
    expect(out.timeline.tempo[0]?.qpm).toBeGreaterThanOrEqual(132);
    expect(out.timeline.tempo[0]?.qpm).toBeLessThanOrEqual(156);
  });
  it('bass on 1, two light chord responses on 2 and 3', () => {
    const { compiled } = realise(waltz);
    const full = (q: number) => posInBar(compiled, q).full;
    const bass = compiled.backing.filter((n) => n.role === 'bass' && full(n.q));
    expect(bass.filter((n) => posInBar(compiled, n.q).pos === 0).length / bass.length).toBeGreaterThan(0.9);
    const comp = compiled.backing.filter((n) => n.role === 'comp' && full(n.q));
    const onTwoThree = comp.filter((n) => [1, 2].includes(posInBar(compiled, n.q).pos));
    expect(onTwoThree.length / comp.length).toBeGreaterThan(0.85);
    const bassVel = bass.reduce((s, n) => s + n.vel, 0) / bass.length;
    const compVel = comp.reduce((s, n) => s + n.vel, 0) / comp.length;
    expect(compVel).toBeLessThanOrEqual(bassVel);
  });
  it('strings answer between sung lines rather than doubling the tune', () => {
    const { compiled } = realise(waltz);
    const counter = compiled.backing.filter((n) => n.role === 'counter');
    expect(counter.length).toBeGreaterThan(0);
    const onsets = new Map(compiled.melody.map((m) => [Math.round(m.aq * 48), m.midi % 12]));
    const doubled = counter.filter((n) => onsets.get(Math.round(n.q * 48)) === n.midi % 12);
    expect(doubled.length / counter.length).toBeLessThan(0.25);
    expect(compiled.backing.filter((n) => n.perc).every((n) => n.vel <= 70)).toBe(true);
  });
});

describe('the compiler rejects broken music with concrete errors', () => {
  it('a missing syllable', () => {
    const broken = { ...reggae, melody: reggae.melody.slice(1) };
    const c = compilePlan(digest, broken);
    expect(c.ok).toBe(false);
    expect(c.errors.join(' ')).toMatch(/ev:P1-m0-n0@0/);
  });
  it('an impossible bar (a hit past the bar line)', () => {
    const pat = reggae.patterns[0];
    if (!pat) throw new Error('fixture has patterns');
    const broken = { ...reggae, patterns: [{ ...pat, hits: [...pat.hits, { at: 4.25, dur: 0.25, tone: 'chord' as const, vel: 60, art: 'short' as const, tech: null, oct: null }] }, ...reggae.patterns.slice(1)] };
    const c = compilePlan(digest, broken);
    expect(c.ok).toBe(false);
    expect(c.errors.length).toBeGreaterThan(0);
  });
  it('two sung notes on top of each other', () => {
    const [a, b, ...rest] = reggae.melody;
    if (!a || !b) throw new Error('fixture has melody');
    const c = compilePlan(digest, { ...reggae, melody: [a, { ...b, q: a.q }, ...rest] });
    expect(c.ok).toBe(false);
  });
  it('a failed plan never reaches the stage', () => {
    const r = realisePlan(song, digest, { ...reggae, melody: [] }, null);
    expect(r.ok).toBe(false);
  });
});

describe('keep my singing rhythm', () => {
  it('a locked style keeps every sung note where it was', () => {
    const lock = { melody: digest.melody.map((n) => ({ id: n.id, q: n.q, dur: n.dur })), qpm: digest.qpm };
    const r = realisePlan(song, digest, waltz, lock);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    for (const m of r.value.compiled.melody) {
      const o = digest.melody.find((n) => n.id === m.id);
      expect(m.aq).toBeCloseTo(o?.q ?? -1, 6);
    }
  });
});
