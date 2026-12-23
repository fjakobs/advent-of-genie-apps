/**
 * In-memory scan jobs per owner. A new job for the same owner cancels the previous one, so a
 * stale job can never replace a newer scan. Results expire after 45 minutes.
 */
import { randomUUID } from 'node:crypto';
import type { ScanResult, ScanState, ScanStep } from './pipeline';

export type JobStatus = 'running' | 'done' | 'failed' | 'cancelled';

export interface Job {
  id: string;
  owner: string;
  createdAt: number;
  status: JobStatus;
  message: string;
  fraction: number;
  /** Current reading step and when it started (ms), for the progress screen. */
  step: ScanStep | null;
  stepStartedAt: number;
  abort: AbortController;
  result: (ScanResult & { state: ScanState }) | null;
  error: { code: string; message: string; recapture?: { page: number; code: string; message: string }[] } | null;
  /** Clean source pages (metadata stripped) kept for saving and retries. */
  sources: { mime: string; bytes: Buffer; crop: unknown; rotation: number }[];
  /** Passage retry in flight. */
  busy: boolean;
}

const TTL = 45 * 60_000;
const jobs = new Map<string, Job>();

function sweep() {
  const now = Date.now();
  for (const [id, j] of jobs) if (now - j.createdAt > TTL) jobs.delete(id);
}

export function createJob(owner: string, sources: Job['sources']): Job {
  sweep();
  for (const j of jobs.values()) {
    if (j.owner === owner && j.status === 'running') {
      j.abort.abort();
      j.status = 'cancelled';
      j.message = 'Replaced by a newer scan';
    }
  }
  const job: Job = { id: randomUUID(), owner, createdAt: Date.now(), status: 'running', message: 'Starting', fraction: 0, step: null, stepStartedAt: Date.now(), abort: new AbortController(), result: null, error: null, sources, busy: false };
  jobs.set(job.id, job);
  return job;
}

/** Same response for "missing" and "not yours". */
export function getJob(owner: string, id: string): Job | null {
  const j = jobs.get(id);
  return j && j.owner === owner ? j : null;
}

export function cancelJob(owner: string, id: string): boolean {
  const j = getJob(owner, id);
  if (!j) return false;
  if (j.status === 'running') {
    j.abort.abort();
    j.status = 'cancelled';
    j.message = 'Cancelled';
  }
  return true;
}

export function deleteJob(owner: string, id: string) {
  const j = getJob(owner, id);
  if (j) jobs.delete(id);
}
