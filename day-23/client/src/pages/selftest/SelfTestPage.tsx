/**
 * Checkpoint B: renders the practice song offline through the real synth + scheduler and
 * checks onsets, pitch, levels and silence on the rendered audio.
 */
import { useState } from 'react';
import { Link } from 'react-router';
import {
  Badge,
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@databricks/appkit-ui/react';
import { AdventHeader } from '@/components/AdventHeader';
import type { Seat } from '@/music/arrangement/arrange';
import { buildMaster, midiToHz, playVoice } from '@/music/audio/synth';
import { loadPracticeSong, type LoadedSong } from '@/music/load';
import { loopLines, wholeSong } from '@/music/playback/programs';
import { Scheduler, type Program } from '@/music/playback/scheduler';

interface Result {
  name: string;
  pass: boolean;
  detail: string;
}

const SR = 22050;

async function render(
  song: LoadedSong,
  program: Program,
  opts: { seats?: Seat[]; speed?: number; transpose?: number; reverb?: boolean } = {}
) {
  const events = song.arrangement.tracks.flatMap((t) => t.events);
  const s = new Scheduler(events, program, { speed: opts.speed ?? 1, transpose: opts.transpose ?? 0 });
  s.start(0.05);
  const len = s.endTime() + 2;
  const ctx = new OfflineAudioContext(1, Math.ceil(len * SR), SR);
  const master = buildMaster(ctx, opts.reverb ?? false);
  master.output.connect(ctx.destination);
  const kinds = new Map(song.arrangement.tracks.map((t) => [t.seat, t.kind]));
  for (let t = 0; t < len; t += 0.025) {
    for (const n of s.tick(t)) {
      if (n.seat !== 'click' && opts.seats && !opts.seats.includes(n.seat)) continue;
      if (n.seat === 'click' && opts.seats) continue;
      const kind = n.seat === 'click' ? 'click' : (kinds.get(n.seat) ?? 'piano');
      playVoice(ctx, master.input, kind, n.midi, n.velocity, n.when, n.dur);
    }
  }
  const buf = await ctx.startRendering();
  return { data: buf.getChannelData(0), sched: s, len };
}

/**
 * Onsets: 5 ms RMS envelope; a frame starts a note when the level 30 ms later is at least
 * 1.6x the quietest of the previous 40 ms. Onset = first such frame, notes >= 120 ms apart.
 */
function onsets(data: Float32Array, from = 0): number[] {
  const win = Math.round(SR * 0.005);
  const env: number[] = [];
  for (let i = 0; i + win < data.length; i += win) {
    let s = 0;
    for (let j = i; j < i + win; j++) s += (data[j] ?? 0) ** 2;
    env.push(Math.sqrt(s / win));
  }
  const peak = Math.max(...env);
  const out: number[] = [];
  let last = -1;
  for (let k = 8; k + 6 < env.length; k++) {
    const t = (k * win) / SR;
    if (t < from || t - last < 0.12) continue;
    const floor = Math.min(...env.slice(k - 8, k + 1));
    const ahead = env[k + 6] ?? 0;
    if (ahead > peak * 0.08 && ahead > Math.max(floor, peak * 0.004) * 1.6 && (env[k + 1] ?? 0) > (env[k] ?? 0)) {
      out.push(t);
      last = t;
    }
  }
  return out;
}

/** Fundamental by autocorrelation over 60 ms starting at `at`. */
function pitchAt(data: Float32Array, at: number): number {
  const start = Math.round(at * SR);
  const n = Math.round(0.06 * SR);
  let best = 0;
  let bestLag = 0;
  for (let lag = Math.round(SR / 1000); lag < Math.round(SR / 70); lag++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += (data[start + i] ?? 0) * (data[start + i + lag] ?? 0);
    if (s > best) {
      best = s;
      bestLag = lag;
    }
  }
  return bestLag ? SR / bestLag : 0;
}

const peakOf = (d: Float32Array, a = 0, b = d.length) => {
  let p = 0;
  for (let i = a; i < b; i++) p = Math.max(p, Math.abs(d[i] ?? 0));
  return p;
};
const cents = (f: number, ref: number) => 1200 * Math.log2(f / ref);

async function runAll(push: (r: Result) => void) {
  const song = await loadPracticeSong();
  const tl = song.timeline;
  const guide = await render(song, wholeSong(tl, false), { seats: ['guide'] });
  const expected = tl.events.filter((e) => e.partId === tl.melody.partId).map((e) => e.startSec + 0.05);
  const found = onsets(guide.data);
  const errs = expected.map((e) => Math.min(...found.map((f) => Math.abs(f - e))));
  const worst = Math.max(...errs) * 1000;
  // 46 attacks: repeated pitches are re-articulated, so every one appears as an onset.
  push({
    name: 'Guide: 46 attacks at the written times',
    pass: worst < 15 && found.length === expected.length,
    detail: `${found.length} onsets found, worst offset ${worst.toFixed(1)} ms`,
  });

  const f0 = pitchAt(guide.data, 0.05 + 0.15);
  push({
    name: 'Guide: first note is C4',
    pass: Math.abs(cents(f0, midiToHz(60))) < 25,
    detail: `${f0.toFixed(1)} Hz (C4 = 261.6 Hz)`,
  });

  const up = await render(song, wholeSong(tl, false), { seats: ['guide'], transpose: 2 });
  const f2 = pitchAt(up.data, 0.05 + 0.15);
  push({
    name: 'Key +2: first note is D4',
    pass: Math.abs(cents(f2, midiToHz(62))) < 25,
    detail: `${f2.toFixed(1)} Hz (D4 = 293.7 Hz)`,
  });

  const slow = await render(song, wholeSong(tl, false), { seats: ['guide'], speed: 0.75 });
  const fs = pitchAt(slow.data, 0.05 + 0.15);
  const slowEnd = slow.sched.endTime() - 0.05;
  push({
    name: '75% speed: 30 s, same pitch',
    pass: Math.abs(slowEnd - 30) < 0.001 && Math.abs(cents(fs, f0)) < 10,
    detail: `${slowEnd.toFixed(3)} s, ${fs.toFixed(1)} Hz`,
  });

  const full = await render(song, wholeSong(tl, true), { reverb: true });
  const peak = peakOf(full.data);
  push({ name: 'Full band: no clipping', pass: peak < 0.99 && peak > 0.05, detail: `peak ${peak.toFixed(3)}` });
  const countIn = onsets(full.data).filter((t) => t < 1.25 + 0.05 - 0.05);
  push({
    name: 'Count-in: two clicks, then “O” at 1.250 s',
    pass: countIn.length === 2,
    detail: `${countIn.length} clicks before 1.25 s`,
  });
  const tail = peakOf(full.data, Math.round((full.sched.endTime() + 1.6) * SR));
  push({ name: 'Silence after the last note', pass: tail < 0.01, detail: `tail peak ${tail.toFixed(4)}` });

  const loop = await render(song, loopLines(tl, 2, 3, 3), { seats: ['guide'] });
  const lo = onsets(loop.data);
  const perPass = tl.events.filter(
    (e) => e.partId === tl.melody.partId && e.startSec >= 7.5 - 1e-9 && e.startSec < 15 - 1e-9
  ).length;
  push({
    name: 'Loop lines 3–4 three times',
    pass: lo.length === perPass * 3,
    detail: `${lo.length} onsets, expected ${perPass * 3}`,
  });

  const drumOnly = await render(song, wholeSong(tl, false), { seats: ['drum'] });
  const noGuide = await render(song, wholeSong(tl, false), { seats: ['piano', 'bass', 'glock', 'drum'] });
  push({
    name: 'Muting: each seat renders on its own',
    pass: peakOf(drumOnly.data) > 0.01 && peakOf(noGuide.data) > 0.01,
    detail: `drum ${peakOf(drumOnly.data).toFixed(3)}, band without guide ${peakOf(noGuide.data).toFixed(3)}`,
  });
}

export function SelfTestPage() {
  const [results, setResults] = useState<Result[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const run = async () => {
    setResults([]);
    setError('');
    setRunning(true);
    try {
      await runAll((r) => setResults((xs) => [...xs, r]));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setRunning(false);
  };
  const passed = results.filter((r) => r.pass).length;
  return (
    <div className="min-h-screen bg-oat">
      <AdventHeader />
      <main className="mx-auto flex max-w-[960px] flex-col gap-5 px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight text-navy">Audio self-test</h1>
            <p className="text-sm text-ink-muted">
              Renders the practice song offline (no speakers needed) and measures the result.
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" asChild>
              <Link to="/">Back to the stage</Link>
            </Button>
            <Button
              onClick={() => void run()}
              disabled={running}
              className="bg-cta text-snow hover:bg-cta-hover"
              data-testid="run-selftest"
            >
              {running ? 'Running…' : 'Run tests'}
            </Button>
          </div>
        </div>
        {results.length > 0 && (
          <p data-testid="selftest-summary" className="text-sm font-semibold text-navy">
            {passed} of {results.length} passed{running ? ' so far' : ''}
          </p>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="rounded-2xl border border-line bg-snow">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Check</TableHead>
                <TableHead>Result</TableHead>
                <TableHead>Measured</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {results.length === 0 && (
                <TableRow>
                  <TableCell colSpan={3} className="py-8 text-center text-ink-muted">
                    {running ? 'Rendering…' : 'Press “Run tests”.'}
                  </TableCell>
                </TableRow>
              )}
              {results.map((r) => (
                <TableRow key={r.name}>
                  <TableCell className="font-medium">{r.name}</TableCell>
                  <TableCell>
                    <Badge className={r.pass ? 'bg-evergreen text-snow' : 'bg-destructive text-snow'}>
                      {r.pass ? 'Pass' : 'Fail'}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-mono text-xs tabular-nums text-ink-muted">{r.detail}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </main>
    </div>
  );
}
