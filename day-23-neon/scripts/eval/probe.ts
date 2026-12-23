/** Dev-only: run the real pipeline on one private image. Usage: tsx scripts/eval/probe.ts <file> [x,y,w,h] */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { GatewayAdapter, Router, getTrace } from '../../server/routing/router';
import { preparePage } from '../../server/recognition/images';
import { recognise } from '../../server/recognition/pipeline';
import { devCredentials } from './creds';

const [file, cropArg, outName] = process.argv.slice(2);
if (!file) throw new Error('file required');
const crop = cropArg && cropArg !== '-' ? (([x, y, w, h]) => ({ x: x ?? 0, y: y ?? 0, w: w ?? 1, h: h ?? 1 }))(cropArg.split(',').map(Number)) : null;
const router = new Router(new GatewayAdapter(devCredentials()));
const page = await preparePage(readFileSync(file), crop, 0);
const t0 = Date.now();
const r = await recognise([page], { router, onProgress: (m) => console.log('·', m) });
mkdirSync('.tmp/private/runs', { recursive: true });
const name = outName ?? 'probe';
writeFileSync(`.tmp/private/runs/${name}.musicxml`, r.musicxml);
writeFileSync(`.tmp/private/runs/${name}.json`, JSON.stringify({ ...r, musicxml: undefined, elapsedMs: Date.now() - t0, trace: getTrace() }, null, 1));
console.log(JSON.stringify({ ms: Date.now() - t0, calls: r.modelCalls, tempo: r.tempo, notation: r.notation, passages: r.passages.map((p) => ({ m: p.measures, reasons: p.reasons, status: p.status })), recapture: r.recapture, notes: r.notes, trace: getTrace().map((t) => [t.task, t.reason, t.model, t.effort, t.elapsedMs, t.outcome]) }, null, 1));
