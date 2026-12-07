// Dev-only globe tuning page (served at /design by the design plugin; 404 in production).
// Move the sliders, the values auto-save to the dev server, then read them back with
// GET /api/dev/tuning and copy them into DEFAULT_TUNING. See CLAUDE.md, "Globe tuning flow".
import "@/theme";
import { Badge, Button, Label, Switch } from "@databricks/appkit-ui/react";
import { Copy, RotateCcw, Save } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";

import {
  DEFAULT_TUNING,
  sanitizeTuning,
  TUNING_PARAMS,
  type Tuning,
  type TuningParam,
} from "@/lib/globe/tuning";

const EarthGlobe = lazy(() => import("@/components/EarthGlobe"));

type SaveState = { kind: "idle" } | { kind: "saving" } | { kind: "saved"; at: string } | { kind: "error" };

const GROUPS: TuningParam["group"][] = ["Aurora", "Field lines", "City lights", "Atmosphere & clouds", "Earth", "Post & camera"];
const DAY = Date.UTC(2026, 11, 4);

function decimals(step: number) {
  const s = String(step);
  return s.includes(".") ? (s.split(".")[1]?.length ?? 0) : 0;
}

export default function DesignTuningPage() {
  const [tuning, setTuning] = useState<Tuning>({ ...DEFAULT_TUNING });
  const [loaded, setLoaded] = useState(false);
  const [save, setSave] = useState<SaveState>({ kind: "idle" });
  const [kp, setKp] = useState(4);
  const [hour, setHour] = useState(3.85);
  const [rotate, setRotate] = useState(false);
  const [resetToken, setResetToken] = useState(0);
  const [copied, setCopied] = useState(false);

  // Restore the last saved values so a reload keeps your work.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/dev/tuning")
      .then((r) => (r.ok ? r.json() : null))
      .then((j: unknown) => {
        if (cancelled) return;
        const values: unknown = typeof j === "object" && j !== null ? Reflect.get(j, "values") : null;
        if (values) setTuning(sanitizeTuning(values));
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Auto-save (debounced) after the initial restore.
  useEffect(() => {
    if (!loaded) return;
    const t = window.setTimeout(() => {
      setSave({ kind: "saving" });
      fetch("/api/dev/tuning", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(tuning),
      })
        .then((r) => {
          if (!r.ok) throw new Error(String(r.status));
          setSave({ kind: "saved", at: new Date().toLocaleTimeString() });
        })
        .catch(() => setSave({ kind: "error" }));
    }, 400);
    return () => window.clearTimeout(t);
  }, [tuning, loaded]);

  const changedCount = TUNING_PARAMS.filter((p) => tuning[p.key] !== DEFAULT_TUNING[p.key]).length;

  const copyJson = () => {
    void navigator.clipboard
      .writeText(JSON.stringify(tuning, null, 2))
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => undefined);
  };

  return (
    <div className="dark flex h-screen bg-background text-foreground">
      <main className="relative min-w-0 flex-1 bg-background">
        <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading globe…</div>}>
          <EarthGlobe
            kp={kp}
            sunTimeMs={DAY + hour * 3_600_000}
            autoRotate={rotate}
            reducedMotion={false}
            resetToken={resetToken}
            tuning={tuning}
          />
        </Suspense>
        <div className="pointer-events-none absolute left-3 top-3">
          <Badge variant="outline" className="bg-background/70">
            Design · globe tuning (dev only)
          </Badge>
        </div>
      </main>

      <aside className="flex w-[22rem] shrink-0 flex-col border-l border-border bg-card" aria-label="Globe tuning controls">
        <div className="space-y-2 border-b border-border p-4">
          <h1 className="text-base font-semibold">Globe tuning</h1>
          <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
            {save.kind === "saving" && "Saving…"}
            {save.kind === "saved" && `Saved to dev server at ${save.at} · ${changedCount} changed from defaults`}
            {save.kind === "error" && "Could not save to the dev server"}
            {save.kind === "idle" && (loaded ? "Move a slider to save" : "Loading saved values…")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => setTuning({ ...DEFAULT_TUNING })}>
              <RotateCcw className="size-4" aria-hidden="true" />
              Reset to defaults
            </Button>
            <Button size="sm" variant="ghost" onClick={copyJson}>
              {copied ? <Save className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
              {copied ? "Copied" : "Copy JSON"}
            </Button>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
          <section className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Preview inputs (not saved)</h2>
            <RangeRow id="pv-kp" label="Kp" min={0} max={9} step={0.1} value={kp} onChange={setKp} />
            <RangeRow id="pv-hour" label="Sun time (UTC hour, 4 Dec)" min={0} max={24} step={0.05} value={hour} onChange={setHour} />
            <div className="flex items-center justify-between">
              <Label htmlFor="pv-rotate" className="text-sm">
                Auto-rotate
              </Label>
              <Switch id="pv-rotate" checked={rotate} onCheckedChange={setRotate} />
            </div>
            <Button size="sm" variant="ghost" onClick={() => setResetToken((t) => t + 1)}>
              <RotateCcw className="size-4" aria-hidden="true" />
              Reset camera
            </Button>
          </section>

          {GROUPS.map((g) => (
            <section key={g} className="space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g}</h2>
              {TUNING_PARAMS.filter((p) => p.group === g).map((p) => (
                <RangeRow
                  key={p.key}
                  id={`tune-${p.key}`}
                  label={p.label}
                  min={p.min}
                  max={p.max}
                  step={p.step}
                  value={tuning[p.key]}
                  changed={tuning[p.key] !== DEFAULT_TUNING[p.key]}
                  onChange={(v) => setTuning((t) => ({ ...t, [p.key]: v }))}
                />
              ))}
            </section>
          ))}
        </div>
      </aside>
    </div>
  );
}

function RangeRow({
  id,
  label,
  min,
  max,
  step,
  value,
  changed = false,
  onChange,
}: {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  changed?: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor={id} className="text-sm">
          {label}
        </Label>
        <span className={`font-mono text-xs tabular-nums ${changed ? "text-primary" : "text-muted-foreground"}`}>
          {value.toFixed(decimals(step))}
          {changed ? " •" : ""}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-primary"
      />
    </div>
  );
}
