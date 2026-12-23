import { describe, expect, it } from 'vitest';
import { loadPracticeSong } from '../load';
import { loopLines, teachLine, wholeSong } from '../playback/programs';
import { Scheduler, type Program, type ScheduledNote } from '../playback/scheduler';
import type { LoadedSong } from '../load';

/** Drives a scheduler with a fake audio clock in 25 ms ticks and returns everything it emitted. */
function run(song: LoadedSong, program: Program, opts: { speed?: number; transpose?: number; until?: number } = {}) {
  const events = song.arrangement.tracks.flatMap((t) => t.events);
  const s = new Scheduler(events, program, { speed: opts.speed ?? 1, transpose: opts.transpose ?? 0 });
  s.start(0);
  const out: ScheduledNote[] = [];
  const until = opts.until ?? s.endTime() + 1;
  for (let t = 0; t <= until; t += 0.025) out.push(...s.tick(t));
  return { s, out };
}

const guideNotes = (out: ScheduledNote[]) => out.filter((n) => n.seat === 'guide');

describe('Checkpoint C — rehearsal', () => {
  it('counts in beats one and two; "O" at 1.250 s and "Tan" at 1.875 s', async () => {
    const song = await loadPracticeSong();
    const { out } = run(song, wholeSong(song.timeline));
    const clicks = out.filter((n) => n.seat === 'click').map((n) => n.when);
    expect(clicks).toHaveLength(2);
    expect(clicks[0]).toBeCloseTo(0, 9);
    expect(clicks[1]).toBeCloseTo(0.625, 9);
    const g = guideNotes(out);
    expect(g[0]?.when).toBeCloseTo(1.25, 9);
    expect(g[1]?.when).toBeCloseTo(1.875, 9);
    // "Tan" lands on a downbeat.
    const tan = song.timeline.lyrics[1];
    const beat = song.timeline.beats.find((b) => Math.abs(b.sec - (tan?.startSec ?? -1)) < 1e-9);
    expect(beat?.downbeat).toBe(true);
  });

  it('75% speed takes 30 s at unchanged pitch', async () => {
    const song = await loadPracticeSong();
    const a = run(song, wholeSong(song.timeline, false));
    const b = run(song, wholeSong(song.timeline, false), { speed: 0.75 });
    expect(b.s.endTime() - 0).toBeCloseTo(30, 6);
    expect(guideNotes(b.out).map((n) => n.midi)).toEqual(guideNotes(a.out).map((n) => n.midi));
  });

  it('+2 semitones: C4→D4, harmony transposed, percussion and timing unchanged', async () => {
    const song = await loadPracticeSong();
    const a = run(song, wholeSong(song.timeline, false));
    const b = run(song, wholeSong(song.timeline, false), { transpose: 2 });
    expect(guideNotes(a.out)[0]?.midi).toBe(60);
    expect(guideNotes(b.out)[0]?.midi).toBe(62);
    const pitched = (o: ScheduledNote[]) => o.filter((n) => !n.percussion && n.seat !== 'guide');
    expect(pitched(b.out).map((n) => n.midi)).toEqual(pitched(a.out).map((n) => n.midi + 2));
    const perc = (o: ScheduledNote[]) => o.filter((n) => n.percussion).map((n) => [n.midi, n.when.toFixed(6)]);
    expect(perc(b.out)).toEqual(perc(a.out));
    expect(b.out.map((n) => n.when.toFixed(6))).toEqual(a.out.map((n) => n.when.toFixed(6)));
    expect(b.s.endTime()).toBeCloseTo(a.s.endTime(), 9);
  });

  it('loops the middle two lines five times with "Ein" exactly once per pass', async () => {
    const song = await loadPracticeSong();
    const tl = song.timeline;
    const { out, s } = run(song, loopLines(tl, 2, 3, 5));
    const ein = tl.lyrics.find((l) => l.text === 'Ein');
    const einEvent = ein?.soundEventIds[0];
    const einNotes = out.filter((n) => n.eventId === `a:${einEvent}`);
    expect(einNotes).toHaveLength(5);
    expect(new Set(einNotes.map((n) => n.pass))).toEqual(new Set([0, 1, 2, 3, 4]));
    // No "O" from the following line, and no guide note outside the loop span.
    for (const n of guideNotes(out)) {
      expect(n.songT).toBeGreaterThanOrEqual(7.5 - 1e-9);
      expect(n.songT).toBeLessThan(15 - 1e-9);
    }
    expect(s.totalPasses).toBe(5);
  });

  it('teach pass: the response pass mutes only the guide; whole song restores the mix', async () => {
    const song = await loadPracticeSong();
    const { out } = run(song, teachLine(song.timeline, 2));
    const pass0 = out.filter((n) => n.pass === 0);
    const pass1 = out.filter((n) => n.pass === 1);
    expect(guideNotes(pass0).length).toBeGreaterThan(0);
    expect(guideNotes(pass1)).toHaveLength(0);
    const nonGuide = (o: ScheduledNote[]) =>
      o.filter((n) => n.seat !== 'guide' && n.seat !== 'click').map((n) => n.eventId);
    expect(nonGuide(pass1)).toEqual(nonGuide(pass0));
    expect(pass1.filter((n) => n.seat === 'click').length).toBeGreaterThan(0);
    const whole = run(song, wholeSong(song.timeline));
    expect(guideNotes(whole.out)).toHaveLength(46);
  });
});

describe('Scheduler invariants', () => {
  it('20 loops: no drift, no double attacks', async () => {
    const song = await loadPracticeSong();
    const tl = song.timeline;
    const prog = loopLines(tl, 0, 0, 20);
    const { out } = run(song, prog);
    const keys = out.map((n) => n.key);
    expect(new Set(keys).size).toBe(keys.length);
    const seg = prog.segments[0];
    if (!seg) throw new Error('no segment');
    const period = seg.countInBeats * seg.beatSec + (seg.end - seg.start);
    const first = guideNotes(out).filter((n) => n.pass === 0);
    const last = guideNotes(out).filter((n) => n.pass === 19);
    expect(last).toHaveLength(first.length);
    last.forEach((n, i) => expect(Math.abs(n.when - ((first[i]?.when ?? 0) + 19 * period))).toBeLessThan(1e-9));
  });

  it('notes are emitted ahead of time within the 120 ms horizon, never late', async () => {
    const song = await loadPracticeSong();
    const events = song.arrangement.tracks.flatMap((t) => t.events);
    const s = new Scheduler(events, wholeSong(song.timeline), { speed: 1, transpose: 0 });
    s.start(0);
    for (let t = 0; t < 26; t += 0.025) {
      for (const n of s.tick(t)) {
        expect(n.when).toBeGreaterThanOrEqual(t - 1e-9);
        expect(n.when).toBeLessThan(t + 0.12 + 1e-9);
      }
    }
  });

  it('speed change mid-phrase keeps the song position and reschedules without duplicates', async () => {
    const song = await loadPracticeSong();
    const events = song.arrangement.tracks.flatMap((t) => t.events);
    const s = new Scheduler(events, wholeSong(song.timeline, false), { speed: 1, transpose: 0 });
    s.start(0);
    const out: ScheduledNote[] = [];
    let t = 0;
    for (; t < 3; t += 0.025) out.push(...s.tick(t));
    const before = s.positionAt(t).songT;
    // Drop what was queued beyond t (the engine cancels those voices).
    const kept = out.filter((n) => n.when <= t);
    s.retime(t, { speed: 0.5 });
    expect(s.positionAt(t).songT).toBeCloseTo(before, 9);
    const more: ScheduledNote[] = [];
    for (; t < 60; t += 0.025) more.push(...s.tick(t));
    const all = [...kept, ...more];
    const guide = guideNotes(all);
    expect(guide).toHaveLength(46);
    expect(new Set(all.map((n) => n.key)).size).toBe(all.length);
    // After the change, onsets are spaced at half speed.
    const after = guideNotes(more);
    if (after.length >= 2) {
      const a0 = after[0];
      const a1 = after[1];
      if (a0 && a1) expect(a1.when - a0.when).toBeCloseTo((a1.songT - a0.songT) / 0.5, 9);
    }
  });

  it('positionAt tracks lyrics across loop passes', async () => {
    const song = await loadPracticeSong();
    const tl = song.timeline;
    const prog = loopLines(tl, 2, 3, 3);
    const events = song.arrangement.tracks.flatMap((t) => t.events);
    const s = new Scheduler(events, prog, { speed: 1, transpose: 0 });
    s.start(10);
    const seg = prog.segments[0];
    if (!seg) throw new Error('no segment');
    const period = seg.countInBeats * seg.beatSec + (seg.end - seg.start);
    const p = s.positionAt(10 + 2 * period + seg.countInBeats * seg.beatSec + 0.01);
    expect(p.pass).toBe(2);
    expect(p.songT).toBeCloseTo(7.51, 6);
  });
});
