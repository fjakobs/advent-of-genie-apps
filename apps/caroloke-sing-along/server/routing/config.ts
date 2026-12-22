/**
 * Server-side task bindings for every AI call Caroloke makes. This file is the only place a
 * model, reasoning effort or timeout is chosen. Neither client fields nor content found in a
 * score can change these; the router never reads a model name from a request.
 *
 * Bindings can be overridden per deployment with CAROLOKE_ROUTE_<TASK> env vars
 * (e.g. CAROLOKE_ROUTE_SCAN_VERIFY="system.ai.gemini-4-carbon:high"), never from a request.
 */
export type TaskName =
  | 'scan.printed'
  | 'scan.handwritten'
  | 'scan.verify'
  | 'band.select'
  | 'chat.turn'
  | 'music.arrange'
  | 'music.direct';

export type Effort = 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';

/** Which gateway API a binding uses; decides how effort and image detail are sent. */
export type GatewayApi = 'responses' | 'chat';

export interface TaskBinding {
  task: TaskName;
  model: string;
  effort: Effort;
  api: GatewayApi;
  timeoutMs: number;
  maxOutputTokens: number;
  /** Image detail for vision input; null when the API has no such field (send sharp crops). */
  imageDetail: 'original' | 'high' | null;
}

const DEFAULTS: Record<TaskName, Omit<TaskBinding, 'task'>> = {
  'scan.printed': {
    model: 'system.ai.gpt-6-3-astra',
    effort: 'high',
    api: 'responses',
    timeoutMs: 180_000,
    maxOutputTokens: 32_000,
    imageDetail: 'original',
  },
  'scan.handwritten': {
    model: 'system.ai.gpt-6-3-astra',
    effort: 'xhigh',
    api: 'responses',
    timeoutMs: 300_000,
    maxOutputTokens: 40_000,
    imageDetail: 'original',
  },
  'scan.verify': {
    model: 'system.ai.gemini-4-carbon',
    // Lighter check for printed music: high effort spent 3–5 min per small strip and could hit
    // the gateway's 5-minute limit. Handwritten passages use verifyBindingFor('handwritten'),
    // and the transcription fallback to this model still uses high (fallbacksFor).
    effort: 'medium',
    api: 'responses',
    timeoutMs: 240_000,
    maxOutputTokens: 16_000,
    imageDetail: null,
  },
  'band.select': {
    model: 'system.ai.gpt-6-2-sol',
    effort: 'medium',
    api: 'responses',
    timeoutMs: 45_000,
    maxOutputTokens: 4_000,
    imageDetail: null,
  },
  // Compose: one call per chat turn; returns a typed action.
  'chat.turn': {
    model: 'system.ai.gpt-6-2-sol',
    effort: 'low',
    api: 'responses',
    timeoutMs: 60_000,
    maxOutputTokens: 8_000,
    imageDetail: null,
  },
  // Compose: musical rewrites (style, meter, harmony, groove); at most one repair call.
  'music.arrange': {
    model: 'system.ai.gpt-6-3-astra',
    effort: 'high',
    api: 'responses',
    timeoutMs: 300_000,
    maxOutputTokens: 32_000,
    imageDetail: null,
  },
  /** Musical director: how a melody-only song is played (dynamics, breathing, bar figures). */
  'music.direct': {
    model: 'system.ai.gpt-6-3-astra',
    effort: 'medium',
    api: 'responses',
    timeoutMs: 120_000,
    maxOutputTokens: 16_000,
    imageDetail: null,
  },
};

const EFFORTS: readonly Effort[] = ['minimal', 'low', 'medium', 'high', 'xhigh'];
const isEffort = (s: string): s is Effort => EFFORTS.some((e) => e === s);
const MODEL_RE = /^[a-z0-9_]+\.[a-z0-9_]+\.[a-z0-9_-]+$/;

function envOverride(task: TaskName): Partial<Pick<TaskBinding, 'model' | 'effort'>> {
  const raw = process.env[`CAROLOKE_ROUTE_${task.replace('.', '_').toUpperCase()}`]?.trim();
  if (!raw) return {};
  const [model, effort] = raw.split(':');
  if (!model || !MODEL_RE.test(model)) throw new Error(`CAROLOKE_ROUTE for ${task} is not a three-part model name.`);
  return effort && isEffort(effort) ? { model, effort } : { model };
}

export function bindingFor(task: TaskName): TaskBinding {
  return { task, ...DEFAULTS[task], ...envOverride(task) };
}

export const ALL_TASKS: TaskName[] = Object.keys(DEFAULTS).filter((k): k is TaskName => k in DEFAULTS);

/**
 * Double-check binding by notation. Handwriting gets the careful check (high effort, more
 * output room), capped just under the gateway's 5-minute request limit; print gets the lighter one.
 */
export function verifyBindingFor(notation: 'printed' | 'handwritten'): TaskBinding {
  const v = bindingFor('scan.verify');
  return notation === 'handwritten' ? { ...v, effort: 'high', timeoutMs: 290_000, maxOutputTokens: 24_000 } : v;
}

/**
 * First fallback when a primary binding is unavailable. Scan transcription: Astra → the
 * configured scan.verify binding (Gemini high), which then becomes the verifier if Astra recovers.
 * The arranger has none: it fails visibly and offers Retry.
 */
export function fallbackFor(task: TaskName): TaskBinding | null {
  return fallbacksFor(task)[0] ?? null;
}

/**
 * Ordered backups, tried in turn when the model before them is not served (404/5xx) or its answer
 * fails the schema. Sol tasks (short chat replies, band choice) go to Claude Haiku first, a small
 * fast model, then to Astra at the same effort. CAROLOKE_FALLBACK_SOL replaces the list
 * (comma-separated three-part names; names containing "claude" use the chat API).
 */
export function fallbacksFor(task: TaskName): TaskBinding[] {
  if (task === 'scan.printed' || task === 'scan.handwritten') {
    const v = bindingFor('scan.verify');
    return [{ ...v, task, effort: 'high' }];
  }
  if (task !== 'chat.turn' && task !== 'band.select') return [];
  const raw = process.env.CAROLOKE_FALLBACK_SOL?.trim();
  const models = raw ? raw.split(',').map((m) => m.trim()).filter(Boolean) : ['system.ai.claude-haiku-5-5', 'system.ai.gpt-6-3-astra'];
  const b = bindingFor(task);
  return models.flatMap((model) => {
    if (!MODEL_RE.test(model)) throw new Error('CAROLOKE_FALLBACK_SOL is not a list of three-part model names.');
    if (model === b.model) return [];
    const api: GatewayApi = model.includes('claude') ? 'chat' : 'responses';
    return [{ ...b, model, api }];
  });
}
