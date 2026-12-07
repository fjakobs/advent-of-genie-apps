import { createApp, server, analytics, serving } from '@databricks/appkit';
import { design } from '@databricks/appkit/beta';
import type { Request, Response } from 'express';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { DEFAULT_TUNING, sanitizeTuning } from '../client/src/lib/globe/tuning';
import { fallbackBriefing, formatKp, formatUtc, readinessFor, type BriefingInput } from '../client/src/lib/readiness';

const level = z.number().int().min(0).max(5).nullable();
const BriefingBody = z.object({
  mode: z.enum(['snapshot', 'replay', 'lab']),
  G: level,
  S: level,
  R: level,
  kp: z.number().min(0).max(9).nullable(),
  scalesObservedMs: z.number().int().nonnegative().nullable(),
  kpObservedMs: z.number().int().nonnegative().nullable(),
});

function hostnameOf(value: string | undefined): string | null {
  if (!value) return null;
  const first = value.split(',')[0]?.trim() ?? '';
  try {
    return new URL(first.includes('://') ? first : `http://${first}`).hostname;
  } catch {
    return null;
  }
}

/** Reject cross-site state-changing requests: Origin (when present) must match our host. */
function sameOrigin(req: Request): boolean {
  const origin = req.get('origin');
  if (!origin) return true;
  const own = hostnameOf(req.get('x-forwarded-host')) ?? hostnameOf(req.get('host'));
  return own != null && hostnameOf(origin) === own;
}

function describeInputs(b: BriefingInput): string {
  const lv = (k: 'G' | 'S' | 'R') => (b[k] == null ? 'missing' : String(b[k]));
  const source =
    b.mode === 'lab'
      ? 'SIMULATED Storm lab values chosen by the user (not real observations)'
      : b.mode === 'replay'
        ? `REPLAY of imported historical observations; Kp observed ${formatUtc(b.kpObservedMs)}; scales snapshot ${b.scalesObservedMs == null ? 'not available for this time' : `observed ${formatUtc(b.scalesObservedMs)}`}`
        : `Imported NOAA SWPC observation snapshot; scales observed ${formatUtc(b.scalesObservedMs)}; Kp observed ${formatUtc(b.kpObservedMs)}`;
  return [
    `Source: ${source}.`,
    `G (geomagnetic storm, affects navigation) level: ${lv('G')}.`,
    `S (solar radiation storm, affects exposure) level: ${lv('S')}.`,
    `R (radio blackout, affects communications) level: ${lv('R')}.`,
    `Planetary Kp: ${b.kp == null ? 'missing' : formatKp(b.kp)}.`,
    `Deterministic readiness decision (final, do not change it): ${b.readiness}.`,
  ].join('\n');
}

const SYSTEM_PROMPT = `You are Santa's friendly chief space-weather elf writing a short mission briefing for a fictional, educational Christmas app.
Rules:
- Use ONLY the inputs given. Never invent measurements, other values, locations, or future conditions. Do not forecast.
- The readiness decision is given and final. Repeat it exactly; never change or second-guess it.
- Explain in 3 short sentences (max 80 words total): what is happening, which sleigh systems might be affected (navigation for G, exposure for S, communications for R), and what Santa should do in this fictional scenario.
- If an input is missing, say it is unknown rather than guessing. Never treat a missing value as zero.
- Bright auroras are beautiful, not a hazard by themselves.
- If the source is simulated, say it is a simulation. If it is a replay, say it is historical, not live.
- For imported observations, describe conditions as of their observation time. Never say "now", "currently" or "right now", and never imply the data is current.
- No real aviation advice, no radiation dose estimates. Plain text, no markdown.`;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

function extractText(raw: unknown): string | null {
  // AppKit wraps the endpoint response as { ok, data }.
  const result = isObj(raw) && 'data' in raw && isObj(raw.data) ? raw.data : raw;
  if (!isObj(result) || !Array.isArray(result.choices)) return null;
  const first: unknown = result.choices[0];
  if (!isObj(first) || !isObj(first.message)) return null;
  const content = first.message.content;
  if (typeof content === 'string') return content.trim() || null;
  if (Array.isArray(content)) {
    const text = content
      .map((p: unknown) => (isObj(p) && p.type === 'text' && typeof p.text === 'string' ? p.text : ''))
      .join('')
      .trim();
    return text || null;
  }
  return null;
}

// Dev-only globe tuning store: the /design page saves its slider values here, and a developer
// (or the coding agent) reads them back with GET /api/dev/tuning to update DEFAULT_TUNING.
// Never registered in production. See CLAUDE.md, "Globe tuning flow".
const TUNING_FILE = path.join(process.cwd(), '.tmp', 'design-tuning.json');
const TuningBody = z.record(z.string(), z.number().finite());

async function readSavedTuning(): Promise<{ savedAt: string; values: unknown } | null> {
  try {
    const raw: unknown = JSON.parse(await readFile(TUNING_FILE, 'utf8'));
    if (typeof raw !== 'object' || raw === null) return null;
    const savedAt: unknown = Reflect.get(raw, 'savedAt');
    return { savedAt: typeof savedAt === 'string' ? savedAt : '', values: Reflect.get(raw, 'values') };
  } catch {
    return null;
  }
}

function changedFromDefaults(values: ReturnType<typeof sanitizeTuning>) {
  const changed: Record<string, { default: number; value: number }> = {};
  for (const [k, def] of Object.entries(DEFAULT_TUNING)) {
    const v: unknown = Reflect.get(values, k);
    if (typeof v === 'number' && v !== def) changed[k] = { default: def, value: v };
  }
  return changed;
}

createApp({
  plugins: [serving(), analytics(), design(), server()],
  onPluginsReady(appkit) {
    appkit.server.extend((app) => {
      if (process.env.NODE_ENV !== 'production') {
        app.get('/api/dev/tuning', async (_req: Request, res: Response) => {
          const saved = await readSavedTuning();
          const values = sanitizeTuning(saved?.values);
          res.json({ savedAt: saved?.savedAt ?? null, values, changed: changedFromDefaults(values), defaults: DEFAULT_TUNING });
        });
        app.post('/api/dev/tuning', async (req: Request, res: Response) => {
          if (!sameOrigin(req)) {
            res.status(403).json({ error: 'Forbidden' });
            return;
          }
          const parsed = TuningBody.safeParse(req.body);
          if (!parsed.success) {
            res.status(400).json({ error: 'Invalid tuning values' });
            return;
          }
          const values = sanitizeTuning(parsed.data);
          const savedAt = new Date().toISOString();
          try {
            await mkdir(path.dirname(TUNING_FILE), { recursive: true });
            await writeFile(TUNING_FILE, JSON.stringify({ savedAt, values }, null, 2));
            res.json({ savedAt, changed: changedFromDefaults(values) });
          } catch (err) {
            console.error('Saving design tuning failed:', err instanceof Error ? err.message : err);
            res.status(500).json({ error: 'Could not save tuning' });
          }
        });
      }
      app.post('/api/briefing', async (req: Request, res: Response) => {
        if (!sameOrigin(req)) {
          res.status(403).json({ error: 'Forbidden' });
          return;
        }
        const parsed = BriefingBody.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid briefing inputs' });
          return;
        }
        const d = parsed.data;
        // Readiness is recomputed here with the same deterministic rules; the model never decides it.
        const input: BriefingInput = { ...d, readiness: readinessFor({ G: d.G, S: d.S, R: d.R }) };
        try {
          const result = await appkit.serving('default').invoke({
            messages: [
              { role: 'user', content: `${SYSTEM_PROMPT}\n\nInputs:\n${describeInputs(input)}` },
            ],
            max_tokens: 1500,
            reasoning_effort: 'low',
          });
          const text = extractText(result);
          if (!text) throw new Error('Empty model response');
          res.json({ source: 'model', readiness: input.readiness, text });
        } catch (err) {
          console.error('Briefing model call failed:', err instanceof Error ? err.message : err);
          res.json({ source: 'fallback', readiness: input.readiness, text: fallbackBriefing(input) });
        }
      });
    });
  },
}).catch(console.error);
