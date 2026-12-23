/**
 * Dev-only blind test runner (never shipped, never reachable from the app).
 *
 *   tsx scripts/eval/blind-test.ts run [id,id,...]   transcribe the private scans and FREEZE the outputs
 *   tsx scripts/eval/blind-test.ts score <runDir>     only then open the references and compare
 *
 * Blindness: `run` never reads `.tmp/private/refs/` or the reference manifest. It writes each
 * transcription plus a freeze file with SHA-256 hashes. `score` refuses to compare if any frozen
 * output changed afterwards, and checks each reference file against the manifest hash before use.
 * References live in `.tmp/private/refs/<file>` (from the manifest's source URL); they are
 * placed there by hand because the sandbox cannot reach the source site.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { preparePage } from '../../server/recognition/images';
import { recognise } from '../../server/recognition/pipeline';
import { GatewayAdapter, Router, clearTrace, getTrace } from '../../server/routing/router';
import { compareScores } from './compare';
import { devCredentials } from './creds';

const PRIVATE = '.tmp/private';
const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');

/** Crops chosen by looking at the photos only (not at references). */
const CROPS: Record<string, { x: number; y: number; w: number; h: number } | null> = {
  tannenbaum: { x: 0.02, y: 0.447, w: 0.96, h: 0.5 },
};

const Scan = z.object({ id: z.string(), file: z.string(), sha256: z.string() });
const Ref = z.object({ id: z.string(), file: z.string(), sha256: z.string(), written_notes: z.number().optional() });
const Manifest = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item) });
const Freeze = z.object({ startedAt: z.string(), items: z.array(z.object({ id: z.string(), output: z.string(), sha256: z.string() })) });

async function run(only: string[] | null) {
  const scans = Manifest(Scan).parse(JSON.parse(readFileSync(join(PRIVATE, 'scans_manifest.json'), 'utf8'))).items.filter((s) => !only || only.includes(s.id));
  const dir = join(PRIVATE, 'runs', `blind-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(dir, { recursive: true });
  const router = new Router(new GatewayAdapter(devCredentials()));
  const freeze: z.infer<typeof Freeze> = { startedAt: new Date().toISOString(), items: [] };
  for (const s of scans) {
    const bytes = readFileSync(join(PRIVATE, s.file));
    if (sha(bytes) !== s.sha256) throw new Error(`${s.id}: scan file does not match its manifest hash`);
    clearTrace();
    const t0 = Date.now();
    console.log(`▶ ${s.id}`);
    try {
      const page = await preparePage(bytes, CROPS[s.id] ?? null, 0);
      const r = await recognise([page], { router, onProgress: (m) => console.log(`  · ${m}`) });
      const out = join(dir, `${s.id}.musicxml`);
      writeFileSync(out, r.musicxml);
      writeFileSync(
        join(dir, `${s.id}.json`),
        JSON.stringify({ elapsedMs: Date.now() - t0, tempo: r.tempo, notation: r.notation, lyricsPresent: r.lyricsPresent, passages: r.passages.map((p) => ({ measures: p.measures, reasons: p.reasons, status: p.status })), recapture: r.recapture, trace: getTrace() }, null, 1)
      );
      freeze.items.push({ id: s.id, output: `${s.id}.musicxml`, sha256: sha(r.musicxml) });
      console.log(`  ✓ ${s.id} in ${Math.round((Date.now() - t0) / 1000)}s, ${r.passages.length} passage(s) flagged`);
    } catch (e) {
      console.log(`  ✗ ${s.id}: ${e instanceof Error ? e.message : 'failed'}`);
    }
    writeFileSync(join(dir, 'freeze.json'), JSON.stringify(freeze, null, 1));
  }
  console.log(`FROZEN ${dir}`);
}

async function score(dir: string) {
  const freeze = Freeze.parse(JSON.parse(readFileSync(join(dir, 'freeze.json'), 'utf8')));
  for (const f of freeze.items) {
    if (sha(readFileSync(join(dir, f.output))) !== f.sha256) throw new Error(`${f.id}: frozen output was modified after the run; refusing to score`);
  }
  const refs = Manifest(Ref).parse(JSON.parse(readFileSync(join(PRIVATE, 'ref_manifest.json'), 'utf8'))).items;
  const report: Record<string, unknown> = {};
  for (const f of freeze.items) {
    const ref = refs.find((r) => r.id === f.id);
    if (!ref) {
      report[f.id] = { status: 'no reference (reviewed by ear/eye only)' };
      continue;
    }
    const path = join(PRIVATE, 'refs', ref.file);
    if (!existsSync(path)) {
      report[f.id] = { status: `reference missing: place ${ref.file} in ${join(PRIVATE, 'refs')}` };
      continue;
    }
    const bytes = readFileSync(path);
    if (sha(bytes) !== ref.sha256) {
      report[f.id] = { status: 'reference hash mismatch; not used' };
      continue;
    }
    report[f.id] = { status: 'compared', ...(await compareScores(new Uint8Array(readFileSync(join(dir, f.output))), f.output, new Uint8Array(bytes), ref.file)) };
  }
  writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 1));
  console.log(JSON.stringify(report, null, 1));
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === 'run') await run(arg ? arg.split(',') : null);
else if (cmd === 'score' && arg) await score(arg);
else throw new Error('Usage: blind-test.ts run [ids] | score <runDir>');
