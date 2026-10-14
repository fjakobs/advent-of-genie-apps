import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  Rewind,
  FastForward,
  Eye,
  EyeOff,
  Plus,
  Minus,
  LocateFixed,
  Sparkles,
  Flame,
  Spline,
  Gauge,
} from 'lucide-react';
import { DeliveryMap, SPEED_PRESETS, type RawTrip, type Stats, type VizMode } from '../engine/mapEngine';

const fmtDate = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});
const fmtTime = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});
const fmtTick = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' });

const MODES: { id: VizMode; label: string; icon: typeof Sparkles }[] = [
  { id: 'deliveries', label: 'Deliveries', icon: Sparkles },
  { id: 'heatmap', label: 'Heatmap', icon: Flame },
  { id: 'trails', label: 'Trails', icon: Spline },
];

const JUMP_MS = 6 * 60 * 60 * 1000;

function compactMiles(m: number) {
  if (m >= 1000) return `${(m / 1000).toFixed(1)}k`;
  return Math.round(m).toLocaleString('en-US');
}

function santaObservation(s: Stats): string {
  const hood = s.busiestHood;
  const h = s.hour;
  const flight = s.inFlight;
  const pool: string[] = [];
  if (h >= 0 && h < 5) {
    pool.push(`The city sleeps, but ${hood} keeps the sleighs humming at this hour. 🎅`);
    pool.push(`Quiet streets, glowing rooftops — a gentle midnight run through ${hood}.`);
  } else if (h >= 5 && h < 10) {
    pool.push(`Morning rush! ${hood} is lighting up with early deliveries. ☕`);
    pool.push(`Sunrise over the Hudson and already ${flight} sleighs weaving through ${hood}.`);
  } else if (h >= 10 && h < 16) {
    pool.push(`Midday magic: ${hood} is the busiest workshop stop right now.`);
    pool.push(`Santa's elves say ${hood} just can't get enough gifts today.`);
  } else if (h >= 16 && h < 20) {
    pool.push(`Golden hour glow over ${hood} — ${flight} sleighs in flight. ✨`);
    pool.push(`Rush hour sparkle: deliveries pouring into ${hood}.`);
  } else {
    pool.push(`Nightfall lights up ${hood} with a flurry of deliveries. 🎄`);
    pool.push(`The holiday glow deepens — ${hood} is wrapped in moving lights.`);
  }
  if (flight > 400) pool.push(`🎄 Whoa — ${flight.toLocaleString('en-US')} deliveries racing across NYC at once!`);
  if (s.dispatched > 0 && s.dispatched % 1 === 0 && flight < 20 && flight > 0)
    pool.push(`A calm moment: just ${flight} sleigh${flight === 1 ? '' : 's'} drifting over ${hood}.`);
  return pool[Math.floor(Math.random() * pool.length)];
}

function ControlBtn({
  onClick,
  label,
  active,
  children,
  big,
}: {
  onClick: () => void;
  label: string;
  active?: boolean;
  children: React.ReactNode;
  big?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`tm-focus inline-flex items-center justify-center rounded-full transition-colors ${
        big ? 'h-12 w-12' : 'h-10 w-10'
      } ${
        active
          ? 'bg-[#ff3621] text-[#0b2026]'
          : 'bg-white/8 text-[#fff8eb] hover:bg-white/16 border border-white/15'
      }`}
    >
      {children}
    </button>
  );
}

export function TimeMachine({ trips }: { trips: RawTrip[] }) {
  const mapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<DeliveryMap | null>(null);
  const statsRef = useRef<Stats | null>(null);

  const [stats, setStats] = useState<Stats | null>(null);
  const [playing, setPlaying] = useState(
    () => !(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false),
  );
  const [speedIdx, setSpeedIdx] = useState(2);
  const [mode, setMode] = useState<VizMode>('deliveries');
  const [uiHidden, setUiHidden] = useState(false);
  const [obs, setObs] = useState<{ id: number; text: string } | null>(null);

  // Create engine once.
  useEffect(() => {
    if (!mapRef.current || !canvasRef.current) return;
    const engine = new DeliveryMap(mapRef.current, canvasRef.current);
    engineRef.current = engine;
    engine.setStatsCallback((s) => {
      statsRef.current = s;
      setStats(s);
    });
    engine.start();
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  // Feed trips.
  useEffect(() => {
    engineRef.current?.setTrips(trips);
  }, [trips]);

  // Push control state to engine.
  useEffect(() => {
    engineRef.current?.setPlaying(playing);
  }, [playing]);
  useEffect(() => {
    engineRef.current?.setSpeed(SPEED_PRESETS[speedIdx].value);
  }, [speedIdx]);
  useEffect(() => {
    engineRef.current?.setMode(mode);
  }, [mode]);

  // Santa observations — periodic, driven by latest stats, only while playing.
  useEffect(() => {
    const timer = setInterval(() => {
      const s = statsRef.current;
      if (!s || !engineRef.current?.isPlaying()) return;
      setObs({ id: Date.now(), text: santaObservation(s) });
    }, 11000);
    return () => clearInterval(timer);
  }, []);

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.key === 'h' || e.key === 'H') {
        setUiHidden((v) => !v);
      } else if (e.key === 'ArrowRight') {
        engineRef.current?.skip(JUMP_MS);
      } else if (e.key === 'ArrowLeft') {
        engineRef.current?.skip(-JUMP_MS);
      } else if (e.key === 'm' || e.key === 'M') {
        setMode((m) => {
          const i = MODES.findIndex((x) => x.id === m);
          return MODES[(i + 1) % MODES.length].id;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onScrub = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    engineRef.current?.setSimTime(Number(e.target.value));
  }, []);

  const pct = stats && stats.tMax > stats.tMin ? (stats.simTime - stats.tMin) / (stats.tMax - stats.tMin) : 0;

  return (
    <div className="relative flex-1 min-h-0 overflow-hidden bg-[#071a22]">
      <div ref={mapRef} className="absolute inset-0 z-0 h-full w-full" />
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 z-10 h-full w-full" />

      {/* subtle vignette so overlay text stays legible */}
      <div
        className="pointer-events-none absolute inset-0 z-10"
        style={{
          background:
            'radial-gradient(120% 90% at 50% 50%, transparent 55%, rgba(4,10,20,0.55) 100%)',
        }}
      />

      {!uiHidden && (
        <>
          {/* Top-left: title, clock, busiest neighborhood */}
          <div className="tm-fade-up pointer-events-none absolute left-4 top-4 z-20 max-w-[min(92vw,420px)] md:left-6 md:top-6">
            <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#ffe3a2]">
              Day 05 · Time Machine
            </div>
            <h1 className="mt-1 text-2xl font-extrabold leading-tight text-[#fff8eb] drop-shadow-[0_2px_18px_rgba(0,0,0,0.6)] md:text-[32px]">
              Santa&apos;s NYC Delivery <span className="text-[#ff725f]">Time Machine</span>
            </h1>
            {stats && (
              <div className="mt-3 inline-flex flex-col gap-2">
                <div className="stage-glass inline-flex w-fit items-baseline gap-3 rounded-2xl px-4 py-2.5">
                  <span className="tabular text-2xl font-bold text-[#fff8eb] md:text-3xl">
                    {fmtTime.format(stats.simTime)}
                  </span>
                  <span className="text-sm font-medium text-[#aed9c9]">{fmtDate.format(stats.simTime)}</span>
                  <span className="text-[10px] font-semibold tracking-wider text-[#8aa6a0]">ET · 2016</span>
                </div>
                <div className="stage-glass inline-flex w-fit items-center gap-2 rounded-full px-3 py-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#e8b85a]" />
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#aed9c9]">
                    Busiest
                  </span>
                  <span className="text-sm font-bold text-[#ffe3a2]">{stats.busiestHood}</span>
                </div>
              </div>
            )}
          </div>

          {/* Top-right: live stats + view controls */}
          <div className="tm-fade-up absolute right-4 top-4 z-20 flex flex-col items-end gap-3 md:right-6 md:top-6">
            {stats && (
              <div className="flex gap-2.5">
                <StatCard label="Deliveries lit" value={stats.dispatched.toLocaleString('en-US')} tint="#ffe3a2" />
                <StatCard label="Miles flown" value={compactMiles(stats.distanceMiles)} tint="#aee6ff" />
                <StatCard label="In flight" value={stats.inFlight.toLocaleString('en-US')} tint="#ff725f" pulse />
              </div>
            )}
            <div className="stage-glass flex items-center gap-1.5 rounded-full p-1.5">
              <ControlBtn label="Zoom in" onClick={() => engineRef.current?.zoomBy(1.3)}>
                <Plus className="h-5 w-5" />
              </ControlBtn>
              <ControlBtn label="Zoom out" onClick={() => engineRef.current?.zoomBy(1 / 1.3)}>
                <Minus className="h-5 w-5" />
              </ControlBtn>
              <ControlBtn label="Reset view" onClick={() => engineRef.current?.resetView()}>
                <LocateFixed className="h-5 w-5" />
              </ControlBtn>
              <ControlBtn label="Hide controls (H)" onClick={() => setUiHidden(true)}>
                <EyeOff className="h-5 w-5" />
              </ControlBtn>
            </div>
          </div>

          {/* Santa observation toast */}
          {obs && (
            <div
              key={obs.id}
              className="tm-obs pointer-events-none absolute bottom-[132px] left-1/2 z-20 w-[min(90vw,560px)] -translate-x-1/2 md:bottom-[150px]"
            >
              <div className="stage-glass mx-auto w-fit max-w-full rounded-full px-5 py-2.5 text-center text-sm font-medium text-[#fff8eb]">
                {obs.text}
              </div>
            </div>
          )}

          {/* Bottom: cinematic timeline + transport */}
          <div className="tm-fade-up absolute bottom-4 left-1/2 z-30 w-[min(96vw,980px)] -translate-x-1/2 md:bottom-6">
            <div className="stage-glass rounded-2xl px-4 py-3.5 md:px-5">
              {/* scrubber */}
              <div className="flex items-center gap-3">
                <span className="tabular hidden w-20 shrink-0 text-[11px] font-medium text-[#8aa6a0] sm:block">
                  {stats ? fmtTick.format(stats.tMin) : ''}
                </span>
                <input
                  type="range"
                  className="tm-range tm-focus"
                  min={stats?.tMin ?? 0}
                  max={stats?.tMax ?? 1}
                  step={60000}
                  value={stats?.simTime ?? 0}
                  onChange={onScrub}
                  aria-label="Scrub through delivery history"
                  style={{
                    background: `linear-gradient(90deg, #ff725f 0%, #ffe3a2 ${pct * 100}%, rgba(255,255,255,0.14) ${
                      pct * 100
                    }%)`,
                  }}
                />
                <span className="tabular hidden w-20 shrink-0 text-right text-[11px] font-medium text-[#8aa6a0] sm:block">
                  {stats ? fmtTick.format(stats.tMax) : ''}
                </span>
              </div>

              {/* transport + speed + modes */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <ControlBtn label="Restart" onClick={() => engineRef.current?.setSimTime(stats?.tMin ?? 0)}>
                    <SkipBack className="h-5 w-5" />
                  </ControlBtn>
                  <ControlBtn label="Rewind 6 hours" onClick={() => engineRef.current?.skip(-JUMP_MS)}>
                    <Rewind className="h-5 w-5" />
                  </ControlBtn>
                  <ControlBtn label={playing ? 'Pause' : 'Play'} onClick={() => setPlaying((p) => !p)} active big>
                    {playing ? <Pause className="h-6 w-6" /> : <Play className="h-6 w-6" />}
                  </ControlBtn>
                  <ControlBtn label="Fast-forward 6 hours" onClick={() => engineRef.current?.skip(JUMP_MS)}>
                    <FastForward className="h-5 w-5" />
                  </ControlBtn>
                </div>

                <div className="flex items-center gap-1.5">
                  <Gauge className="mr-0.5 h-4 w-4 text-[#8aa6a0]" />
                  {SPEED_PRESETS.map((s, i) => (
                    <button
                      key={s.label}
                      type="button"
                      onClick={() => setSpeedIdx(i)}
                      className={`tm-focus tabular rounded-full px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                        i === speedIdx
                          ? 'bg-[#176b53] text-white'
                          : 'bg-white/8 text-[#aed9c9] hover:bg-white/16'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  {MODES.map((m) => {
                    const Icon = m.icon;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setMode(m.id)}
                        aria-pressed={mode === m.id}
                        className={`tm-focus inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                          mode === m.id
                            ? 'bg-[#e8b85a] text-[#0b2026]'
                            : 'bg-white/8 text-[#aed9c9] hover:bg-white/16'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                        <span className="hidden sm:inline">{m.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Immersive mode: single unobtrusive restore button */}
      {uiHidden && (
        <button
          type="button"
          onClick={() => setUiHidden(false)}
          aria-label="Show controls (H)"
          title="Show controls (H)"
          className="tm-focus stage-glass absolute bottom-5 right-5 z-30 inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-[#fff8eb] transition-opacity hover:opacity-100 opacity-60"
        >
          <Eye className="h-5 w-5" />
          <span className="hidden sm:inline">Show controls</span>
        </button>
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  tint,
  pulse,
}: {
  label: string;
  value: string;
  tint: string;
  pulse?: boolean;
}) {
  return (
    <div className="stage-glass min-w-[86px] rounded-xl px-3 py-2 text-right md:min-w-[104px]">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-[#8aa6a0]">{label}</div>
      <div
        className="tabular text-xl font-bold md:text-2xl"
        style={{ color: tint, textShadow: `0 0 18px ${tint}55` }}
      >
        {pulse && <span className="mr-1 inline-block h-2 w-2 animate-pulse rounded-full" style={{ background: tint }} />}
        {value}
      </div>
    </div>
  );
}
