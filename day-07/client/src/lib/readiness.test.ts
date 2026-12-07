import { describe, expect, it } from 'vitest';
import {
  buildKp,
  buildSnapshots,
  fallbackBriefing,
  formatAge,
  isStale,
  levelsOf,
  matchSnapshot,
  readinessFor,
} from './readiness';

const H = 3600_000;
const row = (t: number, type: string, level: unknown) => ({
  observed_ms: t,
  observation_type: 'current',
  scale_type: type,
  scale_name: type,
  level,
  severity: 'none',
  source_url: 'x',
  ingested_ms: t,
});

describe('readiness rules', () => {
  it('quiet → GO', () => expect(readinessFor({ G: 0, S: 0, R: 0 })).toBe('GO'));
  it('1–2 → CAUTION', () => {
    expect(readinessFor({ G: 1, S: 0, R: 0 })).toBe('CAUTION');
    expect(readinessFor({ G: 0, S: 2, R: 1 })).toBe('CAUTION');
  });
  it('severe 3–5 → HOLD', () => {
    expect(readinessFor({ G: 0, S: 0, R: 3 })).toBe('HOLD');
    expect(readinessFor({ G: 5, S: 1, R: 0 })).toBe('HOLD');
  });
  it('missing or invalid → UNKNOWN, never treated as 0', () => {
    expect(readinessFor(null)).toBe('UNKNOWN');
    expect(readinessFor({ G: null, S: 0, R: 0 })).toBe('UNKNOWN');
    expect(readinessFor({ G: 6, S: 0, R: 0 })).toBe('UNKNOWN');
    expect(readinessFor({ G: 1.5, S: 0, R: 0 })).toBe('UNKNOWN');
  });
});

describe('snapshots from long-format rows', () => {
  it('pivots G/S/R and flags a missing scale as null', () => {
    const snaps = buildSnapshots([row(1000, 'G', '0'), row(1000, 'S', '2'), row(500, 'R', 'bad')]);
    expect(snaps[0]?.observedMs).toBe(1000);
    expect(levelsOf(snaps[0])).toEqual({ G: 0, S: 2, R: null });
    expect(readinessFor(levelsOf(snaps[0]))).toBe('UNKNOWN');
    expect(levelsOf(snaps[1])?.R).toBeNull();
  });
  it('keeps only valid Kp values', () => {
    expect(buildKp([{ observed_ms: '2', kp: '3.33' }, { observed_ms: 1, kp: null }, { observed_ms: 3, kp: 12 }])).toEqual([
      { observedMs: 2, kp: 3.33 },
    ]);
  });
});

describe('replay matching', () => {
  const snaps = buildSnapshots([row(10 * H, 'G', 0), row(10 * H, 'S', 0), row(10 * H, 'R', 0)]);
  it('matches within ±6 h', () => expect(matchSnapshot(snaps, 5 * H)?.observedMs).toBe(10 * H));
  it('unknown outside the window', () => expect(matchSnapshot(snaps, 0)).toBeNull());
});

describe('snapshot age', () => {
  it('formats and flags old snapshots', () => {
    expect(formatAge(0, 30 * 60_000)).toBe('30 min old');
    expect(formatAge(0, 5 * 24 * H)).toBe('5 days old');
    expect(isStale(0, 7 * H)).toBe(true);
    expect(isStale(0, H)).toBe(false);
    expect(formatAge(null, 0)).toBe('—');
  });
});

describe('deterministic fallback briefing', () => {
  it('names missing inputs and simulated scenarios', () => {
    const t = fallbackBriefing({ mode: 'lab', readiness: 'UNKNOWN', G: null, S: 0, R: 0, kp: null, scalesObservedMs: null, kpObservedMs: null });
    expect(t).toContain('simulated');
    expect(t).toContain('No valid reading for G');
    expect(t).not.toContain('Kp is 0');
  });
  it('flags affected systems for a severe case', () => {
    const t = fallbackBriefing({ mode: 'lab', readiness: 'HOLD', G: 4, S: 0, R: 3, kp: 8, scalesObservedMs: null, kpObservedMs: null });
    expect(t).toContain('navigation (G4)');
    expect(t).toContain('radio communications (R3)');
    expect(t).toContain('barn');
  });
});
