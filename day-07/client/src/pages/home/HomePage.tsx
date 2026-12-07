// Promoted from client/src/design/index.tsx
import "@/theme";
import {
  Badge,
  Button,
  Spinner,
  Label,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@databricks/appkit-ui/react";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  ShieldX,
  TriangleAlert,
  Wind,
} from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";

import { AdventHeader } from "@/components/AdventHeader";
import {
  formatAge,
  formatKp,
  formatLevel,
  formatUtc,
  levelsOf,
  matchSnapshot,
  READINESS_TEXT,
  readinessFor,
  SCALE_INFO,
  SCALE_KEYS,
  type BriefingInput,
  type Readiness,
  type ScaleKey,
  type ViewMode,
} from "@/lib/readiness";
import { useHomeData } from "./data";
import { useBriefing } from "./useBriefing";

const EarthGlobe = lazy(() => import("@/components/EarthGlobe"));

const APP_TITLE = "Santa’s Aurora Observatory — Is It Safe to Fly?";

const statusIcons = { GO: ShieldCheck, CAUTION: ShieldAlert, HOLD: ShieldX, UNKNOWN: ShieldQuestion };
const statusClass: Record<Readiness, string> = {
  GO: "bg-success text-success-foreground",
  CAUTION: "bg-warning text-warning-foreground",
  HOLD: "bg-destructive text-destructive-foreground",
  UNKNOWN: "bg-muted text-foreground border border-border",
};

interface LabState {
  G: number;
  S: number;
  R: number;
  kp: number;
}

// Illustrative presets only. They are not historical events.
const PRESETS: { id: string; label: string; values: LabState }[] = [
  { id: "quiet", label: "Quiet skies", values: { G: 0, S: 0, R: 0, kp: 1.3 } },
  { id: "geo", label: "Geomagnetic storm", values: { G: 4, S: 0, R: 1, kp: 8 } },
  { id: "rad", label: "Radiation storm", values: { G: 1, S: 3, R: 0, kp: 4.3 } },
  { id: "radio", label: "Radio blackout", values: { G: 0, S: 0, R: 3, kp: 2.7 } },
];

/**
 * On wide screens the globe is centred between the readiness card (left) and the info panel (right).
 * Measured from the real elements so it follows layout changes; zero on narrow screens.
 */
function useGlobeInsets(dockOpen: boolean) {
  const [insets, setInsets] = useState({ left: 0, right: 0 });
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const measure = () => {
      if (!mq.matches) {
        setInsets({ left: 0, right: 0 });
        return;
      }
      const card = document.getElementById("readiness-card")?.getBoundingClientRect();
      const dock = document.getElementById("mission-dock")?.getBoundingClientRect();
      const stage = document.getElementById("observatory-stage")?.getBoundingClientRect();
      const x0 = stage?.left ?? 0;
      const w = stage?.width ?? window.innerWidth;
      const left = card ? Math.round(card.right - x0) : 0;
      const right = dockOpen && dock ? Math.round(x0 + w - dock.left) : 0;
      setInsets((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    for (const id of ["readiness-card", "mission-dock", "observatory-stage"]) {
      const el = document.getElementById(id);
      if (el) ro.observe(el);
    }
    mq.addEventListener("change", measure);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      mq.removeEventListener("change", measure);
      window.removeEventListener("resize", measure);
    };
  }, [dockOpen]);
  return insets;
}

/**
 * Fixed lighting for the opening view (and Snapshot / Storm lab): 4 Dec, 03:50 UTC puts the sun
 * almost directly behind the Earth as seen from the opening camera, so the visible side is night
 * (city lights, aurora) with the sunlit atmosphere glowing around the rim.
 * Replay still moves the sun to each replayed time.
 */
const LOADING_FADE_MS = 700;

const OPENING_SUN_MS = Date.UTC(2026, 11, 4, 3, 50, 30);

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduced(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduced;
}

function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(t);
  }, [intervalMs]);
  return now;
}

const shortTime = (ms: number) => new Date(ms).toISOString().slice(5, 13).replace("T", " ") + "h";

export default function HomePage() {
  const data = useHomeData();
  const now = useNow();
  const systemReduced = usePrefersReducedMotion();

  const [mode, setMode] = useState<ViewMode>("snapshot");
  const [lab, setLab] = useState<LabState>(PRESETS[0]?.values ?? { G: 0, S: 0, R: 0, kp: 1 });
  const [replayIdx, setReplayIdx] = useState<number | null>(null);
  const [openScale, setOpenScale] = useState<ScaleKey | null>(null);
  const [rotating, setRotating] = useState(() => !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [globeReady, setGlobeReady] = useState(false);
  const [introStart, setIntroStart] = useState(false);
  const [resetToken, setResetToken] = useState(0);
  const [dockOpen, setDockOpen] = useState(true);
  const [briefingExpanded, setBriefingExpanded] = useState(false);
  const [webgl, setWebgl] = useState(true);
  const reducedMotion = systemReduced;
  const insets = useGlobeInsets(dockOpen);
  const loadingDone = (globeReady || !webgl) && !data.loading;
  // Start the intro 1 s after the loading card has finished fading out (fade = LOADING_FADE_MS).
  useEffect(() => {
    if (!loadingDone) return;
    const t = window.setTimeout(() => setIntroStart(true), LOADING_FADE_MS + 1000);
    return () => window.clearTimeout(t);
  }, [loadingDone]);

  const { kpHistory, snapshots, latestSnapshot, latestKp } = data;
  const rIdx = replayIdx ?? kpHistory.length - 1;
  const replayPoint = kpHistory[rIdx] ?? null;
  const replayMatch = replayPoint ? matchSnapshot(snapshots, replayPoint.observedMs) : null;

  // The inputs the selected mode actually uses.
  const view = (() => {
    if (mode === "lab") {
      const labLevels: Record<ScaleKey, number | null> = { G: lab.G, S: lab.S, R: lab.R };
      return {
        levels: labLevels,
        severities: null,
        kp: lab.kp,
        scalesMs: null,
        kpMs: null,
        sunMs: OPENING_SUN_MS,
      };
    }
    if (mode === "replay") {
      return {
        levels: levelsOf(replayMatch),
        severities: replayMatch?.scales ?? null,
        kp: replayPoint?.kp ?? null,
        scalesMs: replayMatch?.observedMs ?? null,
        kpMs: replayPoint?.observedMs ?? null,
        sunMs: replayPoint?.observedMs ?? OPENING_SUN_MS,
      };
    }
    return {
      levels: levelsOf(latestSnapshot),
      severities: latestSnapshot?.scales ?? null,
      kp: latestKp?.kp ?? null,
      scalesMs: latestSnapshot?.observedMs ?? null,
      kpMs: latestKp?.observedMs ?? null,
      sunMs: OPENING_SUN_MS,
    };
  })();

  const status: Readiness = data.loading && mode !== "lab" ? "UNKNOWN" : readinessFor(view.levels);
  const StatusIcon = statusIcons[status];

  const briefingInput: BriefingInput | null =
    data.loading && mode !== "lab"
      ? null
      : {
          mode,
          readiness: status,
          G: view.levels?.G ?? null,
          S: view.levels?.S ?? null,
          R: view.levels?.R ?? null,
          kp: view.kp,
          scalesObservedMs: view.scalesMs,
          kpObservedMs: view.kpMs,
        };
  const { briefing, loading: briefingLoading, refresh } = useBriefing(briefingInput);

  const chartWindow = (() => {
    if (!kpHistory.length) return [];
    const focus = mode === "replay" ? rIdx : kpHistory.length - 1;
    const start = Math.max(0, Math.min(focus - 40, kpHistory.length - 56));
    return kpHistory.slice(start, start + 56).map((p, i) => {
      const sel = start + i === focus;
      return { label: shortTime(p.observedMs), kp: sel ? 0 : p.kp, selected: sel ? p.kp : 0 };
    });
  })();

  const enterMode = (m: string) => {
    if (m !== "snapshot" && m !== "replay" && m !== "lab") return;
    if (m === "lab" && mode !== "lab") {
      const l = levelsOf(latestSnapshot);
      setLab({ G: l?.G ?? 0, S: l?.S ?? 0, R: l?.R ?? 0, kp: latestKp?.kp ?? 2 });
    }
    setMode(m);
  };

  const modeLine = (() => {
    if (mode === "lab")
      return { text: "Storm lab · simulated values, not observations", tone: "lab" as const };
    if (mode === "replay")
      return {
        text: `Replay · historical record, not live · ${formatUtc(replayPoint?.observedMs)}`,
        tone: "replay" as const,
      };
    return {
      text: latestSnapshot
        ? `Observation snapshot · as of ${formatUtc(latestSnapshot.observedMs)} · ${formatAge(latestSnapshot.observedMs, now)}`
        : data.loading
          ? "Observation snapshot · loading imported observations…"
          : "Observation snapshot · no imported scale observations available",
      tone: "snapshot" as const,
    };
  })();

  return (
    <div className="dark min-h-screen bg-background text-foreground">
      <AdventHeader appTitle={APP_TITLE} day={7} />

      <main id="observatory-stage" className="observatory-stage relative isolate overflow-hidden">
        <h1 className="sr-only">{APP_TITLE}</h1>

        <div className="absolute inset-0">
        <Suspense fallback={<div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">Preparing the globe…</div>}>
          <EarthGlobe
            kp={view.kp}
            sunTimeMs={view.sunMs}
            autoRotate={rotating && !reducedMotion}
            reducedMotion={reducedMotion}
            resetToken={resetToken}
            onWebglChange={setWebgl}
            onReady={() => setGlobeReady(true)}
            insetLeft={insets.left}
            insetRight={insets.right}
            introStart={introStart}
          />
        </Suspense>
        <LoadingOverlay
          steps={[
            { label: "Rendering the 3D Earth", done: globeReady || !webgl },
            { label: "Reading imported observations", done: !data.loading },
          ]}
        />
        </div>

        {/* Left side column: the answer, kept clear of the Arctic at the top of the globe */}
        <section
          className="pointer-events-none absolute left-0 top-0 z-10 flex w-full flex-col items-stretch gap-2 p-3 sm:max-w-[19rem] sm:p-4"
          aria-label="Flight readiness"
        >
          <div id="readiness-card" className="glass pointer-events-auto flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl px-4 py-3 shadow-lg" aria-live="polite">
            <span className="text-sm font-semibold sm:text-base">Is it safe for Santa to fly?</span>
            <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-base font-bold tracking-wide ${statusClass[status]}`}>
              <StatusIcon className="size-5" aria-hidden="true" />
              {status}
            </span>
            {mode === "lab" && <Badge variant="outline" className="border-chart-4 text-chart-4">Simulated</Badge>}
            {mode === "replay" && <Badge variant="outline" className="border-chart-2 text-chart-2">Replay</Badge>}
          </div>
          <p className="glass pointer-events-auto rounded-lg px-3 py-1.5 text-xs">
            {modeLine.text}
          </p>
          {data.error && mode !== "lab" && (
            <p className="pointer-events-auto flex items-center gap-1.5 rounded-lg bg-destructive px-3 py-1.5 text-xs font-medium text-destructive-foreground" role="alert">
              <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
              Couldn&rsquo;t read the imported observations, so readiness is UNKNOWN.
            </p>
          )}
          <p className="glass pointer-events-auto hidden rounded-lg px-3 py-1.5 text-xs text-muted-foreground sm:block">
            {READINESS_TEXT[status]}
          </p>

          <div className="pointer-events-auto grid grid-cols-3 gap-2 sm:grid-cols-1">
            {SCALE_KEYS.map((k) => {
              const lv = view.levels?.[k] ?? null;
              return (
                <Button
                  key={k}
                  size="sm"
                  variant={openScale === k ? "secondary" : "outline"}
                  className="glass h-auto min-h-11 w-full min-w-0 justify-start gap-2 px-2 py-1.5 sm:px-3"
                  aria-expanded={openScale === k}
                  aria-controls="scale-detail"
                  onClick={() => setOpenScale(openScale === k ? null : k)}
                >
                  <span className="font-mono text-base font-bold tabular-nums">{formatLevel(k, lv)}</span>
                  <span className="text-left text-xs leading-tight">
                    <span className="block truncate font-semibold">{SCALE_INFO[k].system}</span>
                    <span className="hidden text-muted-foreground sm:block">{SCALE_INFO[k].name}</span>
                  </span>
                </Button>
              );
            })}
          </div>
          {openScale && (
            <div id="scale-detail" className="glass pointer-events-auto rounded-lg px-3 py-2 text-sm">
              <p className="font-semibold">
                {openScale} · {SCALE_INFO[openScale].name}
                {view.severities?.[openScale]?.severity ? ` · NOAA severity: ${view.severities[openScale].severity}` : ""}
              </p>
              <p className="text-muted-foreground">{SCALE_INFO[openScale].explain(view.levels?.[openScale] ?? null)}</p>
            </div>
          )}
        </section>

        {/* Globe controls */}
        <div className="absolute bottom-4 left-4 z-20 hidden max-w-[19rem] flex-col gap-2 lg:flex">
          <div className="flex flex-wrap gap-2" role="toolbar" aria-label="Globe controls">
          <GlobeControls
            rotating={rotating}
            setRotating={setRotating}
            reducedMotion={reducedMotion}
            onReset={() => setResetToken((t) => t + 1)}
            webgl={webgl}
          />
          </div>
        </div>

        {/* Bottom dock */}
        <section
          className="absolute inset-x-0 bottom-0 z-20 px-2 pb-2 sm:px-4 sm:pb-4 lg:inset-y-0 lg:left-auto lg:right-0 lg:w-[22rem] lg:p-4 lg:pl-0"
          aria-label="Mission control"
        >
          <div className="mx-auto flex max-w-6xl flex-col lg:h-full lg:justify-start">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 lg:justify-end">
              <div className="flex flex-wrap gap-2 lg:hidden" role="toolbar" aria-label="Globe controls">
                <GlobeControls
                  rotating={rotating}
                  setRotating={setRotating}
                  reducedMotion={reducedMotion}
                  onReset={() => setResetToken((t) => t + 1)}
                  webgl={webgl}
                  compact
                />
              </div>
              <Button
                size="sm"
                variant="secondary"
                className="min-h-11"
                onClick={() => setDockOpen((o) => !o)}
                aria-expanded={dockOpen}
                aria-controls="mission-dock"
              >
                {dockOpen ? <ChevronDown className="size-4" aria-hidden="true" /> : <ChevronUp className="size-4" aria-hidden="true" />}
                {dockOpen ? "Hide panel" : "Show panel"}
              </Button>
            </div>

            {dockOpen && (
              <div id="mission-dock" className="glass max-h-[40dvh] overflow-y-auto overflow-x-hidden rounded-2xl p-3 shadow-2xl lg:max-h-[calc(100%-3.5rem)]">
                <Tabs value={mode} onValueChange={enterMode}>
                  <TabsList className="flex h-auto w-full flex-wrap">
                    <TabsTrigger value="snapshot" className="min-h-9">Snapshot</TabsTrigger>
                    <TabsTrigger value="replay" className="min-h-9">Replay</TabsTrigger>
                    <TabsTrigger value="lab" className="min-h-9">Storm lab</TabsTrigger>
                  </TabsList>

                  <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_300px] lg:grid-cols-1">
                    <div className="min-w-0">
                      <TabsContent value="snapshot" className="mt-0 space-y-3">
                        <KpChart rows={chartWindow} title="Observed Kp, last 7 days" loading={data.loading} />
                        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3 lg:grid-cols-2">
                          <Stat k="Latest Kp" v={formatKp(latestKp?.kp)} />
                          <Stat k="Kp observed" v={formatUtc(latestKp?.observedMs)} />
                          <Stat k="Scales observed" v={formatUtc(latestSnapshot?.observedMs)} />
                          <Stat k="Snapshot age" v={formatAge(latestSnapshot?.observedMs, now)} />
                          <Stat k="Imported" v={formatUtc(latestSnapshot?.ingestedMs)} />
                        </dl>
                      </TabsContent>

                      <TabsContent value="replay" className="mt-0 space-y-3">
                        <KpChart rows={chartWindow} title="Observed Kp around selected time" loading={data.loading} />
                        {kpHistory.length > 0 ? (
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <Button
                                size="icon"
                                variant="outline"
                                aria-label="Previous 3-hour period"
                                disabled={rIdx <= 0}
                                onClick={() => setReplayIdx(Math.max(0, rIdx - 1))}
                              >
                                <ChevronLeft className="size-4" />
                              </Button>
                              <div className="min-w-48 flex-1">
                                <Label htmlFor="replay-time" className="text-xs text-muted-foreground">
                                  Selected time (UTC): <span className="font-mono text-foreground">{formatUtc(replayPoint?.observedMs)}</span>
                                </Label>
                                <input
                                  id="replay-time"
                                  type="range"
                                  min={0}
                                  max={kpHistory.length - 1}
                                  step={1}
                                  value={rIdx}
                                  onChange={(e) => setReplayIdx(Number(e.target.value))}
                                  className="h-11 w-full accent-primary"
                                  aria-valuetext={`${formatUtc(replayPoint?.observedMs)}, Kp ${formatKp(replayPoint?.kp)}`}
                                />
                              </div>
                              <Button
                                size="icon"
                                variant="outline"
                                aria-label="Next 3-hour period"
                                disabled={rIdx >= kpHistory.length - 1}
                                onClick={() => setReplayIdx(Math.min(kpHistory.length - 1, rIdx + 1))}
                              >
                                <ChevronRight className="size-4" />
                              </Button>
                            </div>
                            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3 lg:grid-cols-2">
                              <Stat k="Kp at selected time" v={formatKp(replayPoint?.kp)} />
                              <Stat k="Matching scales snapshot" v={replayMatch ? formatUtc(replayMatch.observedMs) : "None within ±6 h"} />
                              <Stat k="Range available" v={`${formatUtc(kpHistory[0]?.observedMs)} – ${formatUtc(latestKp?.observedMs)}`} />
                            </dl>
                          </div>
                        ) : (
                          <p className="text-sm text-muted-foreground">{data.loading ? "Loading Kp history…" : "No imported Kp history available."}</p>
                        )}
                      </TabsContent>

                      <TabsContent value="lab" className="mt-0 space-y-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-medium text-muted-foreground">Illustrative presets (not historical events):</span>
                          {PRESETS.map((p) => (
                            <Button key={p.id} size="sm" variant="outline" className="min-h-9" onClick={() => setLab(p.values)}>
                              <Wind className="size-3.5" aria-hidden="true" />
                              {p.label}
                            </Button>
                          ))}
                        </div>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          {SCALE_KEYS.map((k) => (
                            <LabSlider
                              key={k}
                              id={`lab-${k}`}
                              label={`${k} · ${SCALE_INFO[k].name} (simulated)`}
                              value={lab[k]}
                              max={5}
                              step={1}
                              display={`${k}${lab[k]}`}
                              onChange={(v) => setLab((s) => ({ ...s, [k]: v }))}
                            />
                          ))}
                          <LabSlider
                            id="lab-kp"
                            label="Kp index (simulated)"
                            value={lab.kp}
                            max={9}
                            step={0.1}
                            display={formatKp(lab.kp)}
                            onChange={(v) => setLab((s) => ({ ...s, kp: v }))}
                          />
                        </div>
                        <Button variant="secondary" className="min-h-11" onClick={() => setMode("snapshot")}>
                          <RotateCcw className="size-4" aria-hidden="true" />
                          Back to observation snapshot
                        </Button>
                      </TabsContent>
                    </div>

                    <aside className="rounded-xl border border-border/60 bg-background/50 p-2.5" aria-label="Mission briefing" aria-busy={briefingLoading}>
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-sm font-bold">Chief elf&rsquo;s mission briefing</h2>
                        <Button size="sm" variant="ghost" className="min-h-9" onClick={refresh} disabled={briefingLoading || !briefingInput}>
                          <RefreshCw className={`size-4 ${briefingLoading ? "motion-safe:animate-spin" : ""}`} aria-hidden="true" />
                          Refresh
                        </Button>
                      </div>
                      <p id="briefing-text" className={`mt-1 text-sm ${briefingExpanded ? "" : "line-clamp-3"}`} aria-live="polite">
                        {briefing ? briefing.text : briefingLoading ? "The elf is writing a briefing…" : "The briefing appears once observations load."}
                      </p>
                      {briefing && (
                        <Button
                          size="sm"
                          variant="link"
                          className="h-auto px-0 py-1"
                          aria-expanded={briefingExpanded}
                          aria-controls="briefing-text"
                          onClick={() => setBriefingExpanded((v) => !v)}
                        >
                          {briefingExpanded ? "Show less" : "Read full briefing"}
                        </Button>
                      )}
                    </aside>
                  </div>
                </Tabs>

                <footer className="mt-2 flex flex-wrap items-center justify-between gap-1 border-t border-border/50 pt-2 text-xs text-muted-foreground">
                  <ul aria-label="Data sources" className="space-y-0.5">
                    <li>NOAA SWPC space weather scales</li>
                    <li>Planetary Kp index</li>
                    <li>NASA Black Marble 2016 night lights (Suomi NPP VIIRS)</li>
                    <li>NASA Blue Marble Next Generation daytime Earth (Reto Stöckli, NASA GSFC)</li>
                  </ul>
                </footer>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-muted-foreground">{k}</dt>
      <dd className="break-words font-mono text-xs font-medium tabular-nums">{v}</dd>
    </div>
  );
}

function KpChart({ rows, title, loading }: { rows: { label: string; kp: number; selected: number }[]; title: string; loading: boolean }) {
  const values = rows.map((r) => (r.selected > 0 ? r.selected : r.kp));
  const top = Math.max(5, ...values);
  const sel = rows.find((r) => r.selected > 0);
  return (
    <figure className="min-w-0">
      <figcaption className="mb-1 flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
        <span className="font-medium">{title}</span>
        {sel && (
          <span className="shrink-0">
            <span className="text-chart-3">■</span> Kp {formatKp(sel.selected)}
          </span>
        )}
      </figcaption>
      {rows.length ? (
        <>
          <div
            className="flex h-14 items-end gap-px rounded-md border border-border/50 px-1 pt-1"
            role="img"
            aria-label={`Kp bars from ${rows[0]?.label ?? ""} to ${rows[rows.length - 1]?.label ?? ""}${sel ? `, selected Kp ${formatKp(sel.selected)}` : ""}`}
          >
            {rows.map((r, i) => {
              const v = values[i] ?? 0;
              return (
                <div
                  key={r.label}
                  title={`${r.label} UTC · Kp ${formatKp(v)}`}
                  className={`min-w-0 flex-1 rounded-t-sm ${r.selected > 0 ? "bg-chart-3" : v >= 5 ? "bg-chart-4" : "bg-chart-1/70"}`}
                  style={{ height: `${Math.max(4, (v / top) * 100)}%` }}
                />
              );
            })}
          </div>
          <div className="mt-0.5 flex justify-between font-mono text-[11px] text-muted-foreground">
            <span>{rows[0]?.label}</span>
            <span>{rows[rows.length - 1]?.label}</span>
          </div>
        </>
      ) : (
        <div className="flex h-14 items-center justify-center rounded-lg border border-dashed border-border text-sm text-muted-foreground">
          {loading ? "Loading imported Kp…" : "No imported Kp available"}
        </div>
      )}
    </figure>
  );
}

function LabSlider({
  id,
  label,
  value,
  max,
  step,
  display,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  max: number;
  step: number;
  display: string;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id} className="text-xs">
          {label}
        </Label>
        <span className="font-mono text-sm font-bold tabular-nums">{display}</span>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-11 w-full accent-primary"
      />
    </div>
  );
}

function GlobeControls({
  rotating,
  setRotating,
  reducedMotion,
  onReset,
  webgl,
  compact = false,
}: {
  rotating: boolean;
  setRotating: (v: boolean) => void;
  reducedMotion: boolean;
  onReset: () => void;
  webgl: boolean;
  compact?: boolean;
}) {
  if (!webgl) return null;
  const cls = "glass min-h-11 justify-start";
  return (
    <>
      <Button size="sm" variant="ghost" className={cls} onClick={onReset} aria-label="Reset camera to the Arctic view">
        <RotateCcw className="size-4" aria-hidden="true" />
        {!compact && "Reset view"}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        className={cls}
        onClick={() => setRotating(!rotating)}
        aria-pressed={!rotating}
        aria-label={rotating ? "Pause rotation" : "Resume rotation"}
        disabled={reducedMotion}
      >
        {rotating && !reducedMotion ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
        {!compact && (rotating && !reducedMotion ? "Pause rotation" : "Resume rotation")}
      </Button>
    </>
  );
}

function LoadingOverlay({ steps }: { steps: { label: string; done: boolean }[] }) {
  const done = steps.every((st) => st.done);
  return (
    <div
      className={`pointer-events-none absolute inset-0 z-30 flex items-center justify-center transition-opacity duration-700 ${done ? "opacity-0" : "opacity-100"}`}
      aria-hidden={done}
    >
      <div className="glass flex min-w-64 flex-col gap-3 rounded-2xl px-5 py-4 shadow-2xl" role="status" aria-live="polite">
        <div className="flex items-center gap-2 text-sm font-semibold">
          {done ? <Check className="size-4 text-chart-1" aria-hidden="true" /> : <Spinner className="size-4" />}
          {done ? "Observatory ready" : "Warming up the observatory…"}
        </div>
        <ul className="space-y-1.5 text-xs text-muted-foreground">
          {steps.map((st) => (
            <li key={st.label} className="flex items-center gap-2">
              {st.done ? (
                <Check className="size-3.5 text-chart-1" aria-hidden="true" />
              ) : (
                <Spinner className="size-3.5" />
              )}
              <span className={st.done ? "text-foreground" : ""}>{st.label}</span>
              <span className="sr-only">{st.done ? "done" : "in progress"}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
