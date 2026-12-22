/**
 * Photo → MusicXML. Overview (scan.printed) → per-system transcription (scan.printed /
 * scan.handwritten) → code validation + optional OMR evidence → targeted independent
 * verification (scan.verify) → MusicXML. Model choice lives in the router config only.
 */
import { RouteError, type InputPart, type Router } from '../routing/router';
import { bindingFor, verifyBindingFor, type TaskBinding, type TaskName } from '../routing/config';
import { cropRegion, overviewImage, subBox, type PreparedPage } from './images';
import { measureFingerprint, measureIsValid, pitchFingerprint, suggestTempoFromWord, validateSystem, type FlagReason } from './music';
import { contextText, PROMPT_VERSION, SYSTEM_FIT_STANZAS, SYSTEM_OVERVIEW, SYSTEM_TRANSCRIBE, SYSTEM_VERIFY } from './prompts';
import { fitProblem, melodySlots, numberStanzas, printedVerses, slotText, withStanzas, type FittedStanza, type PrintedStanza } from './stanzas';
import { Overview, OVERVIEW_SCHEMA, STANZA_SCHEMA, StanzaFit, SystemReading, SYSTEM_SCHEMA, type Box, type ReadMeasure } from './schema';
import { buildMusicXml, printedQpm, type MeasureLocation, type PlacedSystem, type TempoDecision } from './toMusicXml';

/** Separate optical-music-recognition evidence (e.g. Audiveris) — optional. */
export interface OmrProvider {
  /** Per-measure fingerprints (see measureFingerprint) for a system crop, or null if unavailable. */
  observe(png: Buffer, page: number, system: number): Promise<string[] | null>;
}

/** Where a reading is, for the progress screen. */
export interface ScanStep {
  stage: 'find' | 'read' | 'check' | 'build';
  done: number;
  total: number;
}

/** Model calls a scan runs at once (lines after the first, and double-checks). */
const PARALLEL_CALLS = 3;

/** Runs fn over items with at most `limit` in flight; results keep the input order. */
async function inPool<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      const item = items[i];
      if (item !== undefined) out[i] = await fn(item, i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export type PassageStatus = 'verified' | 'corrected' | 'unresolved';

export interface Passage {
  id: string;
  /** Global measure indices in the output score. */
  measures: number[];
  page: number;
  systemIndex: number;
  box: Box;
  reasons: FlagReason[];
  status: PassageStatus;
  /** Plain-language summary for the singer. */
  summary: string;
  /** Two complete alternatives to audition in context (unresolved conflicts only). */
  alternatives: { label: string; musicxml: string }[];
  extraCalls: number;
}

export interface RecaptureRequest {
  page: number;
  code: 'blank' | 'blurry' | 'not_music' | 'too_dark' | 'cut_off' | 'no_systems' | 'unreadable';
  message: string;
}

export interface ScanResult {
  musicxml: string;
  /** The immutable first readings, exactly as returned and validated. */
  raw: { page: number; systemIndex: number; model: string; reading: SystemReading }[];
  measures: MeasureLocation[];
  passages: Passage[];
  recapture: RecaptureRequest[];
  tempo: TempoDecision;
  notation: { page: number; systemIndex: number; notation: 'printed' | 'handwritten'; task: TaskName; model: string; effort: string }[];
  lyricsPresent: boolean;
  /** The song's title as written on the sheet; null when none was legible. */
  title: string | null;
  promptVersion: string;
  modelCalls: number;
  /** True only when every flagged passage was independently checked by a distinct model. */
  fullyVerified: boolean;
  notes: string[];
}

export class RecaptureError extends Error {
  constructor(readonly requests: RecaptureRequest[]) {
    super(requests.map((r) => r.message).join(' '));
  }
}

export interface PipelineOptions {
  router: Router;
  signal?: AbortSignal;
  jobId?: string;
  omr?: OmrProvider | null;
  title?: string;
  onProgress?: (message: string, fraction: number, step?: ScanStep) => void;
}

export interface WorkSystem {
  page: number;
  systemIndex: number;
  box: Box;
  notation: 'printed' | 'handwritten';
  hasLyrics: boolean;
  cutOff: boolean;
  blurred: boolean;
  crop: Buffer;
  pageRef: PreparedPage;
  reading: SystemReading;
  raw: SystemReading;
  model: string;
  effort: string;
  task: TaskName;
  /** Model family used for the first reading; verifier must differ. */
  primary: TaskBinding;
}

const clone = <T>(v: T): T => structuredClone(v);
const deepFreeze = <T>(v: T): T => {
  if (v && typeof v === 'object') {
    Object.values(v).forEach(deepFreeze);
    Object.freeze(v);
  }
  return v;
};

function iou(a: Box, b: Box): number {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

/** Remove overlapping system boxes (keep the larger) and order top-to-bottom. */
export function dedupeSystems<T extends { box: Box }>(systems: T[]): T[] {
  const sorted = [...systems].sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h);
  const kept: T[] = [];
  for (const s of sorted) if (!kept.some((k) => iou(k.box, s.box) > 0.5 || verticalOverlap(k.box, s.box) > 0.7)) kept.push(s);
  return kept.sort((a, b) => a.box.y - b.box.y);
}

function verticalOverlap(a: Box, b: Box): number {
  const o = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return o / Math.min(a.h, b.h);
}

export async function recognise(pages: PreparedPage[], opts: PipelineOptions): Promise<ScanResult & { state: ScanState }> {
  const { router, signal } = opts;
  const progress = opts.onProgress ?? (() => {});
  let calls = 0;
  const notes: string[] = [];
  const recapture: RecaptureRequest[] = [];
  const check = () => {
    if (signal?.aborted) throw new RouteError('cancelled', 'Cancelled');
  };

  // Transient-failure policy for primary readings: Astra → configured Gemini high.
  let astraDown = false;
  const primaryFor = (task: TaskName): TaskBinding => {
    const b = bindingFor(task);
    if (!astraDown) return b;
    return router.fallback(task) ?? b;
  };

  async function callPrimary<T>(task: TaskName, reason: string, system: string, parts: InputPart[], schema: import('zod').ZodType<T>, jsonSchema: { name: string; schema: Record<string, unknown> }) {
    let binding = primaryFor(task);
    for (let attempt = 0; attempt < 2; attempt++) {
      check();
      calls++;
      try {
        const r = await router.run({ task, reason: attempt ? `${reason}.retry` : reason, system, parts, schema, jsonSchema, signal, jobId: opts.jobId, bindingOverride: binding });
        return { ...r, binding };
      } catch (e) {
        if (!(e instanceof RouteError)) throw e;
        if (e.kind === 'cancelled') throw e;
        const fb = router.fallback(task);
        if (e.transient && fb && binding.model !== fb.model) {
          astraDown = true;
          notes.push(`The usual reader was unavailable (${e.kind}); a backup reader was used.`);
          binding = fb;
          continue;
        }
        if (e.kind === 'invalid_output' && attempt === 0) continue;
        throw e;
      }
    }
    throw new RouteError('unavailable', 'No reader is available right now');
  }

  // 1. Overview per page (and the song's written title, from the first page that shows one).
  const systems: WorkSystem[] = [];
  let heading: string | null = null;
  const printedStanzas: PrintedStanza[] = [];
  for (let p = 0; p < pages.length; p++) {
    const page = pages[p];
    if (!page) continue;
    progress(pages.length > 1 ? `Finding the music on page ${p + 1} of ${pages.length}` : 'Finding the lines of music', (0.1 * p) / pages.length, { stage: 'find', done: p, total: pages.length });
    const ov = await callPrimary('scan.printed', 'overview.locate', SYSTEM_OVERVIEW, [{ type: 'image', mime: 'image/png', data: await overviewImage(page) }], Overview, OVERVIEW_SCHEMA);
    heading ??= cleanHeading(ov.value.heading);
    printedStanzas.push(...ov.value.stanzas);
    if (!ov.value.usable || ov.value.problem !== 'none') {
      const code = ov.value.problem === 'none' ? 'unreadable' : ov.value.problem;
      if (!ov.value.usable) {
        recapture.push({ page: p, code, message: recaptureMessage(code, p, pages.length) });
        continue;
      }
    }
    const found = dedupeSystems(ov.value.systems.filter((s) => s.box.w > 0.05 && s.box.h > 0.01));
    if (found.length === 0) {
      recapture.push({ page: p, code: 'no_systems', message: recaptureMessage('no_systems', p, pages.length) });
      continue;
    }
    for (const [i, s] of found.entries()) {
      // Reuse the whole image when it is one simple system filling the selection.
      const whole = found.length === 1 && s.box.w * s.box.h > 0.6;
      const crop = whole ? page.png : await cropRegion(page, s.box);
      const task: TaskName = s.notation === 'handwritten' ? 'scan.handwritten' : 'scan.printed';
      systems.push({
        page: p,
        systemIndex: i,
        box: whole ? { x: 0, y: 0, w: 1, h: 1 } : s.box,
        notation: s.notation,
        hasLyrics: s.hasLyrics,
        cutOff: s.cutOffEdge !== 'none',
        blurred: s.blurred,
        crop,
        pageRef: page,
        reading: { staves: [], keyFifths: 0, time: null, measures: [], issues: [] },
        raw: { staves: [], keyFifths: 0, time: null, measures: [], issues: [] },
        model: '',
        effort: '',
        task,
        primary: bindingFor(task),
      });
    }
  }
  if (systems.length === 0) throw new RecaptureError(recapture.length ? recapture : [{ page: 0, code: 'no_systems', message: 'We couldn’t find any music in this photo. Retake it with the staves in view.' }]);

  // 2. Transcribe each system with its own binding (print vs handwriting by region).
  // The first line is read alone so it can set clefs, key and meter for the rest; the other lines
  // then run a few at a time, since each is an independent model call of up to a minute or more.
  const total = systems.length;
  let linesDone = 0;
  const lyricsAny = systems.some((s) => s.hasLyrics);
  const reportLines = () =>
    progress(
      total === 1 ? (lyricsAny ? 'Reading the melody and words' : 'Reading the melody') : `${lyricsAny ? 'Reading the melody and words' : 'Reading the melody'} · ${linesDone} of ${total} lines done`,
      0.1 + (0.45 * linesDone) / total,
      { stage: 'read', done: linesDone, total }
    );
  const readLine = async (s: WorkSystem, ctx: string) => {
    const r = await callPrimary(s.task, s.notation === 'handwritten' ? 'transcribe.handwritten' : 'transcribe.printed', SYSTEM_TRANSCRIBE, [{ type: 'text', text: ctx }, { type: 'image', mime: 'image/png', data: s.crop }], SystemReading, SYSTEM_SCHEMA);
    s.raw = deepFreeze(clone(r.value));
    s.reading = clone(r.value);
    s.model = r.model;
    s.effort = r.effort;
    s.primary = r.binding;
    linesDone++;
    reportLines();
    return r.value;
  };
  reportLines();
  const [firstSystem, ...restSystems] = systems;
  if (firstSystem) {
    const first = await readLine(firstSystem, contextText({ clefs: [], keyFifths: 0, time: null, notation: firstSystem.notation }));
    let key = first.keyFifths;
    let time = first.time;
    for (const m of first.measures) {
      if (m.keyFifths !== null) key = m.keyFifths;
      if (m.time) time = m.time;
    }
    const clefs = first.staves.map((x) => x.clef);
    await inPool(restSystems, PARALLEL_CALLS, (s) => readLine(s, contextText({ clefs, keyFifths: key, time, notation: s.notation })));
  }

  // Cross-page duplicate system at a boundary (pages overlapping the same line).
  for (let i = systems.length - 1; i > 0; i--) {
    const a = systems[i - 1];
    const b = systems[i];
    if (!a || !b || a.page === b.page) continue;
    const fa = a.reading.measures.map(measureFingerprint).join('#');
    const fb = b.reading.measures.map(measureFingerprint).join('#');
    if (fa && fa === fb && b.reading.measures.length >= 2) {
      systems.splice(i, 1);
      notes.push(`Page ${b.page + 1} repeated the last line of page ${a.page + 1}; it is played once.`);
    }
  }

  // 3. Validate + OMR evidence.
  const flagged: { s: WorkSystem; measures: number[]; reasons: Set<FlagReason> }[] = [];
  let ctxTime = { beats: 4, beatType: 4 };
  for (const [n, s] of systems.entries()) {
    const checks = validateSystem(s.reading, {
      time: s.reading.time ?? ctxTime,
      isFirstSystem: n === 0,
      isLastSystem: n === systems.length - 1,
      handwritten: s.notation === 'handwritten',
      hasLyrics: s.hasLyrics,
      staffCount: s.reading.staves.length,
    });
    const byMeasure = new Map<number, Set<FlagReason>>();
    for (const c of checks) byMeasure.set(c.measure, new Set(c.reasons));
    if (s.cutOff || s.blurred) s.reading.measures.forEach((_, i) => (byMeasure.get(i) ?? byMeasure.set(i, new Set()).get(i))?.add('cut_off'));
    if (opts.omr) {
      const obs = await opts.omr.observe(s.crop, s.page, s.systemIndex).catch(() => null);
      obs?.forEach((fp, i) => {
        const m = s.reading.measures[i];
        if (m && fp !== measureFingerprint(m)) (byMeasure.get(i) ?? byMeasure.set(i, new Set()).get(i))?.add('omr_conflict');
      });
    }
    // group consecutive measures into passages
    const idx = [...byMeasure.keys()].sort((a, b) => a - b);
    let group: number[] = [];
    const flush = () => {
      if (!group.length) return;
      const reasons = new Set<FlagReason>();
      group.forEach((g) => byMeasure.get(g)?.forEach((r) => reasons.add(r)));
      flagged.push({ s, measures: group, reasons });
      group = [];
    };
    for (const i of idx) {
      if (group.length && i !== (group[group.length - 1] ?? -2) + 1) flush();
      group.push(i);
    }
    flush();
    ctxTime = s.reading.time ?? ctxTime;
    for (const m of s.reading.measures) if (m.time) ctxTime = m.time;
  }

  // 4. Targeted verification: at most two extra calls per flagged passage. Passages are
  // independent, so a few are checked at once; results are applied in page order afterwards.
  const passages: Passage[] = [];
  const altPatches: { s: WorkSystem; measures: number[]; a: ReadMeasure[]; b: ReadMeasure[]; passageIdx: number }[] = [];
  type Checked = { passage: Passage; apply?: ReadMeasure[]; alt?: { a: ReadMeasure[]; b: ReadMeasure[] } };
  let checksDone = 0;
  const reportChecks = () =>
    progress(
      flagged.length === 1 ? 'Double-checking one unsure passage' : `Double-checking ${numberWord(flagged.length)} unsure passages · ${checksDone} of ${flagged.length} done`,
      0.55 + (0.4 * checksDone) / flagged.length,
      { stage: 'check', done: checksDone, total: flagged.length }
    );
  if (flagged.length) reportChecks();
  const checkOne = async (f: (typeof flagged)[number]): Promise<Checked> => {
    check();
    const n = f.measures.length;
    const first = f.s.reading.measures[f.measures[0] ?? 0];
    const last = f.s.reading.measures[f.measures[n - 1] ?? 0];
    const box = first && last ? subBox(f.s.box, first.x0 - 0.04, last.x1 + 0.04) : f.s.box;
    const base: Omit<Passage, 'status' | 'summary' | 'alternatives' | 'extraCalls'> = {
      id: `p${f.s.page}-${f.s.systemIndex}-${f.measures[0]}`,
      measures: [],
      page: f.s.page,
      systemIndex: f.s.systemIndex,
      box,
      reasons: [...f.reasons],
    };
    const onlyCutOff = [...f.reasons].every((r) => r === 'cut_off');
    if (onlyCutOff) {
      return { passage: { ...base, status: 'unresolved', summary: 'Part of this line is cut off or blurred. Retake just this strip.', alternatives: [], extraCalls: 0 } };
    }
    const verifierBinding = distinctVerifier(f.s.primary, f.s.notation);
    if (!verifierBinding) {
      return { passage: { ...base, status: 'unresolved', summary: 'No second reader was available to check this passage. Listen to it, or retake the strip.', alternatives: [], extraCalls: 0 } };
    }
    const strip = await cropRegion(f.s.pageRef, box, 0.004);
    const ctx = contextText({ clefs: f.s.reading.staves.map((x) => x.clef), keyFifths: f.s.reading.keyFifths, time: f.s.reading.time, expectedMeasures: n, notation: f.s.notation });
    let extra = 0;
    let verifier: ReadMeasure[] | null = null;
    try {
      extra++;
      calls++;
      const v = await router.run({
        task: 'scan.verify',
        reason: `verify.${[...f.reasons][0] ?? 'flag'}`,
        system: SYSTEM_VERIFY,
        parts: [{ type: 'text', text: ctx }, { type: 'image', mime: 'image/png', data: strip }],
        schema: SystemReading,
        jsonSchema: SYSTEM_SCHEMA,
        signal,
        jobId: opts.jobId,
        bindingOverride: verifierBinding,
      });
      verifier = v.value.measures.length === n ? v.value.measures : null;
      if (!verifier) notes.push(`A check of page ${f.s.page + 1} saw a different number of measures.`);
    } catch (e) {
      if (e instanceof RouteError && e.kind === 'cancelled') throw e;
      verifier = null;
    }
    const primary = f.measures.map((i) => f.s.reading.measures[i]).filter((m): m is ReadMeasure => !!m);
    const t = f.s.reading.time ?? ctxTime;
    const allowShort = (i: number) => i === 0 || i === f.s.reading.measures.length - 1;
    if (!verifier) {
      return { passage: { ...base, status: 'unresolved', summary: 'We couldn’t double-check this passage. Listen to it, or retake the strip.', alternatives: [], extraCalls: extra } };
    }
    const agree = primary.every((m, i) => verifier && verifier[i] && measureFingerprint(m) === measureFingerprint(verifier[i]));
    const primaryValid = primary.every((m, i) => measureIsValid(m, t, allowShort(f.measures[i] ?? 0)));
    const verifierValid = verifier.every((m, i) => measureIsValid(m, t, allowShort(f.measures[i] ?? 0)));
    if (agree && primaryValid) {
      return { passage: { ...base, status: 'verified', summary: 'Checked by a second reader: it agrees.', alternatives: [], extraCalls: extra } };
    }
    // Rhythm-only disagreement where only one reading is valid: the visible pitches agree,
    // so the valid rhythm is the single musically valid reading. Never decide pitch on bar length.
    const samePitches = primary.every((m, i) => verifier && verifier[i] && pitchFingerprint(m) === pitchFingerprint(verifier[i]));
    if (samePitches && verifierValid && !primaryValid) {
      return { passage: { ...base, status: 'corrected', summary: 'A rhythm was fixed after a second reading.', alternatives: [], extraCalls: extra }, apply: verifier };
    }
    // Two plausible readings conflict: one targeted xhigh reread of the original pixels.
    let reread: ReadMeasure[] | null = null;
    const rereadBinding = rereadBindingFor(f.s.primary);
    if (rereadBinding && extra < 2) {
      try {
        extra++;
        calls++;
        const rr = await router.run({
          task: 'scan.handwritten',
          reason: 'reread.conflict',
          system: SYSTEM_VERIFY,
          parts: [{ type: 'text', text: ctx }, { type: 'image', mime: 'image/png', data: strip }],
          schema: SystemReading,
          jsonSchema: SYSTEM_SCHEMA,
          signal,
          jobId: opts.jobId,
          bindingOverride: rereadBinding,
        });
        reread = rr.value.measures.length === n ? rr.value.measures : null;
      } catch (e) {
        if (e instanceof RouteError && e.kind === 'cancelled') throw e;
      }
    }
    const rereadAgreesVerifier = !!reread && reread.every((m, i) => verifier && verifier[i] && measureFingerprint(m) === measureFingerprint(verifier[i]));
    const rereadValid = !!reread && reread.every((m, i) => measureIsValid(m, t, allowShort(f.measures[i] ?? 0)));
    if (reread && rereadAgreesVerifier && rereadValid) {
      return { passage: { ...base, status: 'corrected', summary: 'Corrected: two independent readings agree.', alternatives: [], extraCalls: extra }, apply: reread };
    }
    const rereadAgreesPrimary = !!reread && reread.every((m, i) => primary[i] && measureFingerprint(m) === measureFingerprint(primary[i]));
    return {
      passage: {
      ...base,
      status: 'unresolved',
      summary: rereadAgreesPrimary ? 'Two readers disagree here. Listen to both and pick the one that matches your page.' : 'This passage is hard to read. Listen to both versions, edit a word, or retake the strip.',
      alternatives: [],
        extraCalls: extra,
      },
      alt: { a: primary.map(clone), b: verifier.map(clone) },
    };
  };
  const checked = await inPool(flagged, PARALLEL_CALLS, async (f) => {
    const out = await checkOne(f);
    checksDone++;
    reportChecks();
    return out;
  });
  for (const [i, c] of checked.entries()) {
    const f = flagged[i];
    if (!f) continue;
    if (c.apply) applyMeasures(f.s, f.measures, c.apply);
    passages.push(c.passage);
    if (c.alt) altPatches.push({ s: f.s, measures: f.measures, a: c.alt.a, b: c.alt.b, passageIdx: passages.length - 1 });
  }

  // 5. Verses printed as text below the music, fitted to the tune's notes.
  const stanzas: FittedStanza[] = [];
  const readings = systems.map((s) => s.reading);
  const slots = melodySlots(readings);
  const toFit = slots.length ? numberStanzas(printedStanzas, printedVerses(readings)) : [];
  if (toFit.length) {
    progress(toFit.length === 1 ? 'Fitting the extra verse to the tune' : `Fitting ${toFit.length} extra verses to the tune`, 0.95, { stage: 'build', done: 0, total: 1 });
    const ask = (feedback: string) =>
      callPrimary('scan.printed', feedback ? 'stanzas.fit.retry' : 'stanzas.fit', SYSTEM_FIT_STANZAS, [
        {
          type: 'text',
          text: [
            `The tune has ${slots.length} sung slots:`,
            slotText(slots),
            '',
            ...toFit.map((v, i) => `Verse ${i + 1} of ${toFit.length} to fit (printed as verse ${v.verse}):\n${v.text}\n`),
            `Return ${toFit.length} verse(s) in this order, each with exactly ${slots.length} syllables.`,
            feedback,
          ].join('\n'),
        },
      ], StanzaFit, STANZA_SCHEMA);
    try {
      let fit = await ask('');
      const problems = () => toFit.map((v, i) => fitProblem(fit.value.verses[i]?.syllables ?? [], slots.length, v.text));
      if (problems().some((x) => x)) {
        const said = problems().map((x, i) => (x ? `Verse ${i + 1}: ${x}` : '')).filter(Boolean).join(' ');
        fit = await ask(`Your previous answer did not fit. ${said} Try again.`);
      }
      const left: number[] = [];
      problems().forEach((x, i) => {
        const v = toFit[i];
        const syl = fit.value.verses[i]?.syllables;
        if (!v) return;
        if (x || !syl) left.push(v.verse);
        else stanzas.push({ verse: v.verse, syllables: syl });
      });
      if (stanzas.length) notes.push(`${versesWord(stanzas.map((v) => v.verse))} printed below the music ${stanzas.length === 1 ? 'was' : 'were'} fitted to the tune.`);
      if (left.length) notes.push(`${versesWord(left)} printed below the music couldn’t be fitted to the tune and ${left.length === 1 ? 'is' : 'are'} left out.`);
    } catch (e) {
      if (e instanceof RouteError && e.kind === 'cancelled') throw e;
      notes.push(`${versesWord(toFit.map((v) => v.verse))} printed below the music couldn’t be fitted to the tune and ${toFit.length === 1 ? 'is' : 'are'} left out.`);
    }
  }

  // 6. Tempo: printed number > word suggestion > default suggestion.
  const tempo = decideTempo(systems);
  progress('Putting the song together', 0.97, { stage: 'build', done: 0, total: 1 });
  const state: ScanState = {
    systems,
    tempo,
    title: opts.title?.trim() || heading || 'Untitled scan',
    heading,
    passages,
    stanzas,
    candidates: new Map(altPatches.map((ap) => [passages[ap.passageIdx]?.id ?? '', { s: ap.s, measures: ap.measures, options: [{ label: 'Version A', ms: ap.a }, { label: 'Version B', ms: ap.b }] }])),
    flaggedMeasures: new Map(flagged.map((f, i) => [passages[i]?.id ?? '', { s: f.s, measures: f.measures }])),
    recapture,
    notes,
    calls,
  };
  return render(state);
}

export interface ScanState {
  systems: WorkSystem[];
  tempo: TempoDecision;
  title: string;
  /** Title as written on the sheet (null when none was legible). */
  heading?: string | null;
  passages: Passage[];
  /** Verses printed as text below the music, fitted to the tune's slots. */
  stanzas?: FittedStanza[];
  candidates: Map<string, { s: WorkSystem; measures: number[]; options: { label: string; ms: ReadMeasure[] }[] }>;
  flaggedMeasures: Map<string, { s: WorkSystem; measures: number[] }>;
  recapture: RecaptureRequest[];
  notes: string[];
  calls: number;
}

/** Build the client result (base MusicXML + per-passage alternatives) from the current state. */
export function render(state: ScanState): ScanResult & { state: ScanState } {
  const { systems, tempo, title } = state;
  const placed = (): PlacedSystem[] => {
    const readings = withStanzas(systems.map((s) => s.reading), state.stanzas ?? []);
    return systems.map((s, i) => ({ page: s.page, systemIndex: s.systemIndex, box: s.box, reading: readings[i] ?? s.reading }));
  };
  const built = buildMusicXml(title, placed(), tempo);
  const firstOf = new Map<string, number>();
  built.measures.forEach((l, k) => {
    const key = `${l.page}:${l.systemIndex}`;
    if (!firstOf.has(key)) firstOf.set(key, k);
  });
  for (const p of state.passages) {
    const f = state.flaggedMeasures.get(p.id);
    const start = f ? firstOf.get(`${f.s.page}:${f.s.systemIndex}`) : undefined;
    if (f && start !== undefined) p.measures = f.measures.map((mi) => start + mi);
    const c = state.candidates.get(p.id);
    if (!c || p.status !== 'unresolved') {
      p.alternatives = [];
      continue;
    }
    const saved = c.measures.map((i) => c.s.reading.measures[i]);
    p.alternatives = c.options.map((o) => {
      applyMeasures(c.s, c.measures, o.ms);
      const xml = buildMusicXml(title, placed(), tempo).xml;
      return { label: o.label, musicxml: xml };
    });
    saved.forEach((m, k) => {
      const idx = c.measures[k];
      if (m && idx !== undefined) c.s.reading.measures[idx] = m;
    });
  }
  const lyricsPresent = systems.some((s) => s.reading.measures.some((m) => m.voices.some((v) => v.events.some((e) => e.lyrics.length > 0))));
  return {
    musicxml: built.xml,
    raw: systems.map((s) => ({ page: s.page, systemIndex: s.systemIndex, model: s.model, reading: s.raw })),
    measures: built.measures,
    passages: state.passages,
    recapture: state.recapture,
    tempo,
    notation: systems.map((s) => ({ page: s.page, systemIndex: s.systemIndex, notation: s.notation, task: s.task, model: s.model, effort: s.effort })),
    lyricsPresent,
    promptVersion: PROMPT_VERSION,
    modelCalls: state.calls,
    title: state.heading ?? null,
    fullyVerified: state.passages.every((p) => p.status !== 'unresolved'),
    notes: state.notes,
    state,
  };
}

/** The singer picked one audition candidate: apply it and mark the passage resolved by them. */
export function choosePassage(state: ScanState, passageId: string, option: number): boolean {
  const c = state.candidates.get(passageId);
  const p = state.passages.find((x) => x.id === passageId);
  const o = c?.options[option];
  if (!c || !p || !o) return false;
  applyMeasures(c.s, c.measures, o.ms);
  p.status = 'corrected';
  p.summary = `You picked ${o.label} by listening.`;
  state.candidates.delete(passageId);
  return true;
}

/**
 * Singer-initiated retry of one passage: from a retaken strip photo, or the original pixels
 * again at xhigh. Adds a new candidate to audition; never silently replaces the reading.
 */
export async function retryPassage(state: ScanState, passageId: string, strip: Buffer | null, opts: PipelineOptions): Promise<boolean> {
  const f = state.flaggedMeasures.get(passageId);
  const p = state.passages.find((x) => x.id === passageId);
  if (!f || !p) return false;
  const n = f.measures.length;
  const png = strip ?? (await cropRegion(f.s.pageRef, p.box, 0.004));
  const ctx = contextText({ clefs: f.s.reading.staves.map((x) => x.clef), keyFifths: f.s.reading.keyFifths, time: f.s.reading.time, expectedMeasures: n, notation: f.s.notation });
  opts.onProgress?.(`Reading ${n === 1 ? 'one measure' : `${numberWord(n)} measures`} again`, 0.5);
  state.calls++;
  const r = await opts.router.run({
    task: 'scan.handwritten',
    reason: strip ? 'retake.strip' : 'retry.passage',
    system: SYSTEM_VERIFY,
    parts: [{ type: 'text', text: ctx }, { type: 'image', mime: 'image/png', data: png }],
    schema: SystemReading,
    jsonSchema: SYSTEM_SCHEMA,
    signal: opts.signal,
    jobId: opts.jobId,
  });
  if (r.value.measures.length !== n) {
    p.summary = `The new reading found ${r.value.measures.length} measures instead of ${n}. Try retaking just this strip.`;
    return true;
  }
  const current = f.measures.map((i) => f.s.reading.measures[i]).filter((m): m is ReadMeasure => !!m);
  const c = state.candidates.get(passageId) ?? { s: f.s, measures: f.measures, options: [{ label: 'Version A', ms: current.map(clone) }] };
  c.options.push({ label: strip ? 'Retaken strip' : `Version ${String.fromCharCode(65 + c.options.length)}`, ms: r.value.measures });
  state.candidates.set(passageId, c);
  p.status = 'unresolved';
  p.summary = 'A new reading is ready. Listen to each version and pick the one that matches your page.';
  return true;
}

function applyMeasures(s: WorkSystem, idx: number[], ms: ReadMeasure[]) {
  idx.forEach((i, k) => {
    const m = ms[k];
    if (m) s.reading.measures[i] = { ...clone(m), x0: s.reading.measures[i]?.x0 ?? m.x0, x1: s.reading.measures[i]?.x1 ?? m.x1 };
  });
}

const family = (model: string) => (model.includes('gemini') ? 'gemini' : model.includes('gpt') ? 'gpt' : model.includes('claude') ? 'claude' : model);

/** The verifier must be a different model than the one that produced the reading. */
function distinctVerifier(primary: TaskBinding, notation: 'printed' | 'handwritten'): TaskBinding | null {
  const v = verifyBindingFor(notation);
  if (family(v.model) !== family(primary.model)) return v;
  // Primary was the Gemini fallback: Astra verifies independently.
  const a = bindingFor('scan.printed');
  return family(a.model) !== family(primary.model) ? { ...a, task: 'scan.verify' } : null;
}

/** Targeted reread at xhigh with the primary transcription model (Astra). */
function rereadBindingFor(primary: TaskBinding): TaskBinding | null {
  const h = bindingFor('scan.handwritten');
  return family(h.model) === family(primary.model) ? h : null;
}

function decideTempo(systems: WorkSystem[]): TempoDecision {
  for (const s of systems)
    for (const m of s.reading.measures) {
      if (m.tempoPrinted) return { kind: 'printed', qpm: printedQpm(m.tempoPrinted), text: m.tempoText, beatUnit: { type: m.tempoPrinted.beatUnit, dotted: m.tempoPrinted.dotted, perMinute: m.tempoPrinted.perMinute } };
    }
  for (const s of systems)
    for (const m of s.reading.measures) {
      const q = suggestTempoFromWord(m.tempoText);
      if (q) return { kind: 'suggested', qpm: q, text: m.tempoText, beatUnit: null };
    }
  const word = systems.flatMap((s) => s.reading.measures).find((m) => m.tempoText)?.tempoText ?? null;
  return { kind: 'suggested', qpm: 96, text: word, beatUnit: null };
}

function recaptureMessage(code: RecaptureRequest['code'], page: number, total: number): string {
  const where = total > 1 ? `Page ${page + 1}` : 'This photo';
  switch (code) {
    case 'blank':
      return `${where} looks blank. Retake it with the music in view.`;
    case 'blurry':
      return `${where} is too blurry to read. Hold the phone steady and retake it.`;
    case 'too_dark':
      return `${where} is too dark. Retake it in better light.`;
    case 'not_music':
      return `${where} doesn’t look like sheet music.`;
    case 'cut_off':
      return `${where} cuts off part of the music. Step back and retake it.`;
    default:
      return `We couldn’t find music on ${where.toLowerCase()}. Retake it with the staves in view.`;
  }
}

const numberWord = (n: number) => ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][n] ?? String(n);

/** "Verse 3" / "Verses 3 and 4" / "Verses 3, 4 and 5". */
function versesWord(vs: number[]): string {
  if (vs.length === 1) return `Verse ${vs[0]}`;
  return `Verses ${vs.slice(0, -1).join(', ')} and ${vs[vs.length - 1]}`;
}

/** A written heading tidied for use as a song title: trimmed, no leading number or trailing dot. */
function cleanHeading(h: string | null): string | null {
  if (!h) return null;
  const t = h
    .replace(/\s+/g, ' ')
    .replace(/^\s*(no\.?\s*)?\d+[.)]?\s+/i, '')
    .replace(/[.\s]+$/, '')
    .trim();
  return t.length >= 2 && t.length <= 120 ? t : null;
}
