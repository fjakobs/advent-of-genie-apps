// Deterministic, fictional readiness rules for Santa's toy flight policy.
// Pure functions only: no AI, no network. Covered by readiness.test.ts.

export type Readiness = 'GO' | 'CAUTION' | 'HOLD' | 'UNKNOWN';
export type ScaleKey = 'G' | 'S' | 'R';
export type ViewMode = 'snapshot' | 'replay' | 'lab';

export interface ScaleReading {
  level: number | null; // null = missing or invalid, never shown as 0
  severity: string | null;
  scaleName: string | null;
}

export interface ScaleSnapshot {
  observedMs: number;
  observationType: string;
  sourceUrl: string | null;
  ingestedMs: number | null;
  scales: Record<ScaleKey, ScaleReading>;
}

export interface KpPoint {
  observedMs: number;
  kp: number;
}

export interface RawScaleRow {
  observed_ms: unknown;
  observation_type: unknown;
  scale_type: unknown;
  scale_name: unknown;
  level: unknown;
  severity: unknown;
  source_url: unknown;
  ingested_ms: unknown;
}

export interface RawKpRow {
  observed_ms: unknown;
  kp: unknown;
}

export const SCALE_KEYS: ScaleKey[] = ['G', 'S', 'R'];

const toNum = (v: unknown): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const toStr = (v: unknown): string | null =>
  typeof v === 'string' ? (v === '' ? null : v) : typeof v === 'number' || typeof v === 'boolean' ? String(v) : null;

/** A valid NOAA scale level is an integer 0–5. Anything else is invalid (null). */
export function validLevel(v: unknown): number | null {
  const n = toNum(v);
  return n != null && Number.isInteger(n) && n >= 0 && n <= 5 ? n : null;
}

/** A valid Kp is 0–9. */
export function validKp(v: unknown): number | null {
  const n = toNum(v);
  return n != null && n >= 0 && n <= 9 ? n : null;
}

const emptyReading = (): ScaleReading => ({ level: null, severity: null, scaleName: null });

/** Groups long-format rows (one per scale) into snapshots, newest first. */
export function buildSnapshots(rows: RawScaleRow[]): ScaleSnapshot[] {
  const byTime = new Map<number, ScaleSnapshot>();
  for (const r of rows) {
    const t = toNum(r.observed_ms);
    if (t == null) continue;
    let snap = byTime.get(t);
    if (!snap) {
      snap = {
        observedMs: t,
        observationType: toStr(r.observation_type) ?? 'unknown',
        sourceUrl: toStr(r.source_url),
        ingestedMs: toNum(r.ingested_ms),
        scales: { G: emptyReading(), S: emptyReading(), R: emptyReading() },
      };
      byTime.set(t, snap);
    }
    const key = toStr(r.scale_type)?.toUpperCase();
    if (key === 'G' || key === 'S' || key === 'R') {
      snap.scales[key] = {
        level: validLevel(r.level),
        severity: toStr(r.severity),
        scaleName: toStr(r.scale_name),
      };
    }
  }
  return [...byTime.values()].sort((a, b) => b.observedMs - a.observedMs);
}

export function buildKp(rows: RawKpRow[]): KpPoint[] {
  const out: KpPoint[] = [];
  for (const r of rows) {
    const t = toNum(r.observed_ms);
    const kp = validKp(r.kp);
    if (t != null && kp != null) out.push({ observedMs: t, kp });
  }
  return out.sort((a, b) => a.observedMs - b.observedMs);
}

/** max(G,S,R) = 0 → GO; 1–2 → CAUTION; 3–5 → HOLD; any missing/invalid → UNKNOWN. */
export function readinessFor(levels: Record<ScaleKey, number | null> | null | undefined): Readiness {
  if (!levels) return 'UNKNOWN';
  let max = 0;
  for (const k of SCALE_KEYS) {
    const v = validLevel(levels[k]);
    if (v == null) return 'UNKNOWN';
    max = Math.max(max, v);
  }
  if (max === 0) return 'GO';
  if (max <= 2) return 'CAUTION';
  return 'HOLD';
}

export function levelsOf(s: ScaleSnapshot | null | undefined): Record<ScaleKey, number | null> | null {
  if (!s) return null;
  return { G: s.scales.G.level, S: s.scales.S.level, R: s.scales.R.level };
}

/** Replay match window: a scale snapshot counts for a Kp time only if within ±6 h. */
export const REPLAY_MATCH_MS = 6 * 3600_000;

export function matchSnapshot(snapshots: ScaleSnapshot[], atMs: number): ScaleSnapshot | null {
  let best: ScaleSnapshot | null = null;
  for (const s of snapshots) {
    const d = Math.abs(s.observedMs - atMs);
    if (d <= REPLAY_MATCH_MS && (!best || d < Math.abs(best.observedMs - atMs))) best = s;
  }
  return best;
}

/** Snapshot older than this is flagged as old. */
export const STALE_AFTER_MS = 6 * 3600_000;

export function formatAge(fromMs: number | null | undefined, nowMs: number): string {
  if (fromMs == null || !Number.isFinite(fromMs) || !Number.isFinite(nowMs)) return '—';
  const diff = nowMs - fromMs;
  if (diff < 0) return 'in the future (check clock)';
  const min = Math.floor(diff / 60000);
  if (min < 60) return `${min} min old`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h} h ${min % 60} min old`;
  const d = Math.floor(h / 24);
  return `${d} days old`;
}

export function isStale(fromMs: number | null | undefined, nowMs: number): boolean {
  return fromMs == null || !Number.isFinite(fromMs) || nowMs - fromMs > STALE_AFTER_MS;
}

export function formatUtc(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return '—';
  return `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

export function formatKp(kp: number | null | undefined): string {
  return kp == null || !Number.isFinite(kp) ? '—' : kp.toFixed(2).replace(/\.?0+$/, '') || '0';
}

export function formatLevel(key: ScaleKey, level: number | null): string {
  return level == null ? `${key}?` : `${key}${level}`;
}

export const SCALE_INFO: Record<ScaleKey, { name: string; system: string; explain: (l: number | null) => string }> = {
  G: {
    name: 'Geomagnetic storms',
    system: 'Navigation',
    explain: (l) =>
      l == null
        ? 'No valid G reading in this snapshot.'
        : l === 0
          ? 'No geomagnetic storm. Compass and satellite navigation behave normally in the toy rules.'
          : l <= 2
            ? 'Minor to moderate storm. Expect navigation wobbles at high latitudes.'
            : 'Strong storm. Navigation and power systems may be disturbed.',
  },
  S: {
    name: 'Solar radiation storms',
    system: 'Exposure',
    explain: (l) =>
      l == null
        ? 'No valid S reading in this snapshot.'
        : l === 0
          ? 'No solar radiation storm reported.'
          : l <= 2
            ? 'Elevated energetic particles. Polar routes get extra attention.'
            : 'Severe radiation storm. Polar high-altitude flight is a concern in the toy rules.',
  },
  R: {
    name: 'Radio blackouts',
    system: 'Communications',
    explain: (l) =>
      l == null
        ? 'No valid R reading in this snapshot.'
        : l === 0
          ? 'No radio blackout. HF radio to the North Pole is clear.'
          : l <= 2
            ? 'Minor HF radio fades on the sunlit side of Earth.'
            : 'Wide HF radio blackout on the sunlit side.',
  },
};

export const READINESS_TEXT: Record<Readiness, string> = {
  GO: 'No elevated space-weather concern under Santa’s toy rules. Not a guarantee of flight safety.',
  CAUTION: 'Minor to moderate activity. Santa’s toy rules say fly with extra care.',
  HOLD: 'Strong activity. Santa’s toy rules say hold the sleigh in the hangar.',
  UNKNOWN: 'A required observation is missing or invalid, so no decision can be made.',
};

export interface BriefingInput {
  mode: ViewMode;
  readiness: Readiness;
  G: number | null;
  S: number | null;
  R: number | null;
  kp: number | null;
  scalesObservedMs: number | null;
  kpObservedMs: number | null;
}

/** Deterministic explanation used when the model is unavailable. */
export function fallbackBriefing(b: BriefingInput): string {
  const src =
    b.mode === 'lab'
      ? 'In this simulated Storm lab scenario'
      : b.mode === 'replay'
        ? `In the replayed record for ${formatUtc(b.kpObservedMs)}`
        : `In the imported snapshot observed ${formatUtc(b.scalesObservedMs)}`;
  const parts: string[] = [];
  parts.push(
    `${src}, Kp is ${formatKp(b.kp)}${b.kp != null && b.kp >= 5 ? ', so auroras would be bright and spread toward lower latitudes' : ''}.`,
  );
  const affected: string[] = [];
  if (b.G != null && b.G > 0) affected.push(`navigation (G${b.G})`);
  if (b.S != null && b.S > 0) affected.push(`crew exposure (S${b.S})`);
  if (b.R != null && b.R > 0) affected.push(`radio communications (R${b.R})`);
  const missing = SCALE_KEYS.filter((k) => b[k] == null);
  if (missing.length) parts.push(`No valid reading for ${missing.join(', ')}, so the toy rules cannot decide.`);
  else if (affected.length) parts.push(`Sleigh systems to watch: ${affected.join(', ')}.`);
  else parts.push('No sleigh systems are flagged by the G, S or R scales.');
  const action: Record<Readiness, string> = {
    GO: 'Santa may load the sleigh under the toy rules.',
    CAUTION: 'Santa should fly carefully and keep the backup compass and radio handy.',
    HOLD: 'Santa should keep the reindeer in the barn until things calm down.',
    UNKNOWN: 'The elves should wait for complete observations before deciding.',
  };
  parts.push(action[b.readiness]);
  return parts.join(' ');
}
