/**
 * Compose state for the stage: versions (Original + composed + saved), conversational turns,
 * style buttons, reversible settings patches, A/B comparison and save/reopen.
 *
 * Rules kept here:
 *  - One request id and one base revision per turn; a reply for an older revision or a request
 *    already handled is dropped, never applied over newer changes.
 *  - The current mix keeps playing while a version is prepared; a new version is only switched
 *    to after it passes the same compiler checks the server ran.
 *  - If the arranger fails, nothing changes and Retry is offered; no preset is substituted.
 *  - Direct controls (key, speed, guide, seats, singing rhythm, version switches) never call a model.
 *
 * The logic lives in a plain controller; the hook binds the page's callbacks after each render
 * and re-renders on the controller's snapshots.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { z } from 'zod';
import type { CarolokeEngine } from '@/music/audio/engine';
import { loadSong, type LoadedSong } from '@/music/load';
import { SEAT_SWAPS, type Seat } from '@/music/arrangement/arrange';
import { loopLines } from '@/music/playback/programs';
import { buildDigest, lockFromOriginal, realisePlan, resolveEvents, sameEvents } from '@/music/compose/realise';
import { toNumber } from '@/music/core/rational';
import { practiceBytes } from '@/music/practice/practiceEdition';
import { api, ApiError, type ArrangementRowView, type ComposeJobView, type ModelCallView } from '@/lib/api';
import {
  ArrangementPlan,
  CONFIG_SCHEMA,
  ENGINE_VERSION,
  SEATS,
  SolAction,
  VersionSettings,
  type ScoreDigest,
  type SettingsPatch,
} from '../../../../shared/compose/plan';
import { STYLES, type StyleId } from '../../../../shared/compose/styles';
import { getStageMeta } from './songStore';

export interface ComposeVersion {
  key: string;
  name: string;
  /** Saved arrangement id, once saved. */
  savedId: string | null;
  plan: ArrangementPlan | null;
  song: LoadedSong;
  settings: VersionSettings;
  prompt: string | null;
  models: ModelCallView[];
  /** Replayed from storage with differences from what was saved (engine change). */
  drift: boolean;
  /** Saved on an earlier revision of the score. */
  olderScore: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  options?: string[];
  undo?: boolean;
}

export interface Pending {
  requestId: string;
  progress: string;
  kind: 'turn' | 'style';
}

export interface Failure {
  message: string;
  details: string[];
  retry: () => void;
}

export interface ComposeState {
  versions: ComposeVersion[];
  activeKey: string;
  messages: ChatMessage[];
  pending: Pending | null;
  failure: Failure | null;
  notice: string | null;
  saving: boolean;
  loadingSaved: boolean;
  compare: { showing: string } | null;
  canUndo: boolean;
}

export interface ComposeBindings {
  original: LoadedSong | null;
  title: string;
  lineIndex: number;
  /** Puts a version's song on the stage; playback carries on at the same phrase. */
  show: (song: LoadedSong, phraseId: string | null) => void;
  onPlayback: (command: string, line: number | null) => void;
}

export const ORIGINAL = 'original';
const PRACTICE_KEY = 'caroloke.practiceSongId';
const ACTIVE_KEY = (songId: string) => `caroloke.compose.active.${songId}`;
const uid = () => crypto.randomUUID();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isSeat = (s: string): s is Seat => SEATS.some((x) => x === s);

const SavedConfig = z.object({
  prompt: z.string().nullable().catch(null),
  plan: z.unknown(),
  settings: VersionSettings,
});

export function captureSettings(engine: CarolokeEngine, keepSingingRhythm: boolean): VersionSettings {
  const seats: VersionSettings['seats'] = {};
  for (const [seat, m] of engine.mix) seats[seat] = { kind: m.kind, level: Math.min(1.5, m.level), muted: m.muted };
  return {
    transpose: engine.controls.transpose,
    speed: engine.controls.speed,
    guideLevel: engine.guideLevel,
    seats,
    keepSingingRhythm,
  };
}

/** The seats a version's own arrangement asks for (instrument and starting level). */
function seatsOf(song: LoadedSong): VersionSettings['seats'] {
  const seats: VersionSettings['seats'] = {};
  for (const t of song.arrangement.tracks) seats[t.seat] = { kind: t.kind, level: t.level, muted: false };
  return seats;
}

function applySettings(engine: CarolokeEngine, s: VersionSettings) {
  engine.setControls({ transpose: s.transpose, speed: s.speed });
  engine.setGuideLevel(s.guideLevel);
  for (const seat of SEATS) {
    const x = s.seats[seat];
    if (!x || !engine.mix.has(seat)) continue;
    const kind = SEAT_SWAPS[seat].find((k) => k.kind === x.kind)?.kind;
    engine.setSeat(seat, { level: x.level, muted: x.muted, ...(kind ? { kind } : {}) });
  }
}

function uniqueName(base: string, taken: string[]): string {
  const clean = base.trim().slice(0, 52) || 'New version';
  if (!taken.includes(clean)) return clean;
  for (let i = 2; i < 50; i++) if (!taken.includes(`${clean} ${i}`)) return `${clean} ${i}`;
  return `${clean} ${Date.now() % 1000}`;
}

export class ComposeController {
  state: ComposeState = {
    versions: [],
    activeKey: ORIGINAL,
    messages: [],
    pending: null,
    failure: null,
    notice: null,
    saving: false,
    loadingSaved: false,
    compare: null,
    canUndo: false,
  };
  private listeners = new Set<() => void>();
  private b: ComposeBindings = { original: null, title: '', lineIndex: 0, show: () => undefined, onPlayback: () => undefined };
  private songId: string | null = null;
  private rev = 0;
  private gen = 0;
  private handled = new Set<string>();
  private undoStack: VersionSettings[] = [];
  private digest: ScoreDigest | null = null;
  private scoreRev = 1;
  private cmp: { a: ComposeVersion; b: ComposeVersion; next: 'a' | 'b'; left: number } | null = null;
  private cmpPhrase: string | null = null;
  /** One library save in flight per song, so parallel saves never create two copies. */
  private ensuring: Promise<string> | null = null;
  /** Chat messages are written in order. */
  private chatQueue: Promise<void> = Promise.resolve();
  private chatWarned = false;
  private engine: CarolokeEngine;

  constructor(engine: CarolokeEngine) {
    this.engine = engine;
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getSnapshot = () => this.state;
  private set(patch: Partial<ComposeState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  get active(): ComposeVersion | null {
    return this.state.versions.find((v) => v.key === this.state.activeKey) ?? this.state.versions[0] ?? null;
  }

  bind(b: ComposeBindings) {
    const changed = b.original !== this.b.original;
    this.b = b;
    if (changed) this.reset();
  }

  /** Engine events drive the A/B comparison. */
  onEngine = () => {
    const c = this.cmp;
    if (!c) return;
    const st = this.engine.state;
    if (st === 'ended') {
      if (c.left <= 0) return this.endCompare();
      const v = c.next === 'b' ? c.b : c.a;
      c.next = c.next === 'b' ? 'a' : 'b';
      c.left -= 1;
      this.set({ compare: { showing: v.name } });
      this.playLine(v);
    } else if (st === 'paused') this.endCompare();
  };

  // ── New song on the stage: reset, then reopen saved arrangements. ──
  private reset() {
    this.gen += 1;
    this.handled.clear();
    this.undoStack = [];
    this.rev = 0;
    this.cmp = null;
    this.ensuring = null;
    this.chatWarned = false;
    const original = this.b.original;
    this.set({ messages: [], pending: null, failure: null, notice: null, compare: null, canUndo: false, activeKey: ORIGINAL, versions: [] });
    if (!original) return;
    this.digest = buildDigest(original, this.b.title);
    const base: ComposeVersion = {
      key: ORIGINAL,
      name: 'Original',
      savedId: null,
      plan: null,
      song: original,
      settings: { ...captureSettings(this.engine, false), seats: seatsOf(original) },
      prompt: null,
      models: [],
      drift: false,
      olderScore: false,
    };
    this.set({ versions: [base] });
    const meta = getStageMeta();
    this.songId = meta?.savedId ?? null;
    const known = meta?.savedId ?? (original.isPractice ? localStorage.getItem(PRACTICE_KEY) : null);
    if (!known) return;
    const gen = this.gen;
    this.set({ loadingSaved: true });
    void this.reopen(known, original, gen).finally(() => gen === this.gen && this.set({ loadingSaved: false }));
  }

  private async reopen(id: string, orig: LoadedSong, gen: number) {
    let rows: ArrangementRowView[];
    try {
      const r = await api.arrangements(id);
      rows = r.arrangements;
      this.scoreRev = r.songRevision;
    } catch (e) {
      if (e instanceof ApiError && e.status === 404 && orig.isPractice) localStorage.removeItem(PRACTICE_KEY);
      return;
    }
    if (gen !== this.gen) return;
    this.songId = id;
    void this.loadChat(id, gen);
    const older = new Map<number, LoadedSong>();
    const out: ComposeVersion[] = [];
    for (const row of rows) {
      const cfg = SavedConfig.safeParse(row.config);
      if (!cfg.success) continue;
      const settings = cfg.data.settings;
      let base = orig;
      let olderScore = false;
      if (row.scoreRevision !== this.scoreRev) {
        olderScore = true;
        let s = older.get(row.scoreRevision);
        if (!s) {
          try {
            const r = await api.revision(id, row.scoreRevision);
            s = await loadSong(new TextEncoder().encode(r.musicxml), 'revision.musicxml');
            older.set(row.scoreRevision, s);
          } catch {
            continue;
          }
        }
        base = s;
      }
      let plan: ArrangementPlan | null = null;
      let song = base;
      let drift = false;
      if (cfg.data.plan) {
        const parsed = ArrangementPlan.safeParse(cfg.data.plan);
        if (!parsed.success) continue;
        plan = parsed.data;
        const digest = buildDigest(base, this.b.title);
        const r = realisePlan(base, digest, plan, settings.keepSingingRhythm ? lockFromOriginal(digest) : null);
        if (!r.ok) continue;
        song = r.value.song;
        drift = !!row.events && !sameEvents(resolveEvents(song), row.events);
      }
      out.push({ key: row.id, name: row.name, savedId: row.id, plan, song, settings, prompt: cfg.data.prompt, models: [], drift, olderScore });
    }
    if (gen !== this.gen) return;
    this.set({ versions: [...this.state.versions.filter((v) => !v.savedId), ...out] });
    const last = localStorage.getItem(ACTIVE_KEY(id));
    const again = out.find((v) => v.key === last);
    if (again && this.state.activeKey === ORIGINAL && this.engine.state !== 'playing') this.switchTo(again);
  }

  // ── Switching versions (instant, no model) ──
  switchTo = (v: ComposeVersion, opts: { keepSettings?: boolean } = {}) => {
    const cur = this.active;
    const keep = cur ? captureSettings(this.engine, cur.settings.keepSingingRhythm) : null;
    const versions = cur && keep ? this.state.versions.map((x) => (x.key === cur.key ? { ...x, settings: keep } : x)) : this.state.versions;
    const phraseId = cur?.song.timeline.phrases[this.b.lineIndex]?.id ?? null;
    this.set({ versions, activeKey: v.key });
    this.rev += 1;
    this.b.show(v.song, phraseId);
    applySettings(this.engine, opts.keepSettings && keep ? { ...keep, seats: { ...v.settings.seats, guide: keep.seats.guide } } : v.settings);
    if (this.songId && v.savedId) localStorage.setItem(ACTIVE_KEY(this.songId), v.savedId);
    else if (this.songId) localStorage.removeItem(ACTIVE_KEY(this.songId));
  };

  // ── Settings patches (reversible) ──
  private applyPatch(p: SettingsPatch): string[] {
    const e = this.engine;
    this.undoStack.push(captureSettings(e, this.active?.settings.keepSingingRhythm ?? false));
    const changed: string[] = [];
    const t = p.transposeTo ?? (p.transposeBy !== null ? e.controls.transpose + p.transposeBy : null);
    if (t !== null) {
      e.setControls({ transpose: Math.max(-6, Math.min(6, t)) });
      changed.push('key');
    }
    if (p.speed !== null) {
      e.setControls({ speed: Math.max(0.5, Math.min(1, p.speed)) });
      changed.push('speed');
    }
    if (p.guideLevel !== null) {
      e.setGuideLevel(p.guideLevel);
      changed.push('guide');
    }
    for (const sp of p.seats) {
      const m = e.mix.get(sp.seat);
      if (!m) continue;
      const kind = sp.kind ? SEAT_SWAPS[sp.seat].find((k) => k.kind === sp.kind)?.kind : undefined;
      e.setSeat(sp.seat, {
        ...(sp.muted !== null ? { muted: sp.muted } : {}),
        ...(sp.levelScale !== null ? { level: Math.max(0, Math.min(1, m.level * sp.levelScale)) } : {}),
        ...(kind ? { kind } : {}),
      });
      changed.push(sp.seat);
    }
    if (p.keepSingingRhythm !== null) this.setKeepRhythm(p.keepSingingRhythm);
    if (p.version) {
      const want = p.version.toLowerCase();
      const v = this.state.versions.find((x) => x.name.toLowerCase() === want);
      if (v) this.switchTo(v);
    }
    this.rev += 1;
    this.set({ canUndo: this.undoStack.length > 0 });
    return changed;
  }

  undo = () => {
    const prev = this.undoStack.pop();
    if (!prev) return;
    applySettings(this.engine, prev);
    this.rev += 1;
    this.set({ canUndo: this.undoStack.length > 0, notice: 'Undone.' });
  };

  // ── Keep my singing rhythm (local recompile, no model) ──
  setKeepRhythm = (on: boolean) => {
    const cur = this.active;
    const original = this.b.original;
    if (!cur || !this.digest || !original) return;
    if (!cur.plan) {
      this.set({ versions: this.state.versions.map((x) => (x.key === cur.key ? { ...x, settings: { ...x.settings, keepSingingRhythm: on } } : x)) });
      return;
    }
    const r = realisePlan(original, this.digest, cur.plan, on ? lockFromOriginal(this.digest) : null);
    if (!r.ok) {
      this.set({ notice: `“${cur.name}” needs the singing rhythm to move to fit its ${cur.plan.meter.beats}/${cur.plan.meter.beatType} bars.` });
      return;
    }
    const settings = { ...captureSettings(this.engine, on), keepSingingRhythm: on };
    const next: ComposeVersion = { ...cur, song: r.value.song, settings };
    const phraseId = cur.song.timeline.phrases[this.b.lineIndex]?.id ?? null;
    this.set({ versions: this.state.versions.map((x) => (x.key === cur.key ? next : x)), notice: null });
    this.rev += 1;
    this.b.show(next.song, phraseId);
    applySettings(this.engine, settings);
  };

  // ── Model requests ──
  private turnState() {
    const cur = this.active;
    const s = captureSettings(this.engine, cur?.settings.keepSingingRhythm ?? false);
    return {
      line: Math.max(1, this.b.lineIndex + 1),
      lines: cur?.song.timeline.phrases.length ?? 0,
      playing: this.engine.state === 'playing',
      activeVersion: cur?.name ?? 'Original',
      versions: this.state.versions.map((v) => v.name).slice(0, 30),
      settings: {
        transpose: s.transpose,
        speed: s.speed,
        guideLevel: s.guideLevel,
        keepSingingRhythm: s.keepSingingRhythm,
        seats: SEATS.flatMap((seat) => {
          const x = s.seats[seat];
          return x ? [{ seat, kind: x.kind, muted: x.muted, level: Math.max(0, Math.min(1, x.level)) }] : [];
        }),
      },
      activePlan: cur?.plan ?? null,
    };
  }

  private lock() {
    return this.active?.settings.keepSingingRhythm && this.digest ? lockFromOriginal(this.digest) : null;
  }

  private say(m: Omit<ChatMessage, 'id'>) {
    this.set({ messages: [...this.state.messages.slice(-30), { ...m, id: uid() }] });
    this.persistChat(m);
  }

  /** Earlier conversation about this song, from the library. */
  private async loadChat(songId: string, gen: number) {
    const r = await api.chat(songId).catch(() => null);
    if (!r || gen !== this.gen || !r.messages.length) return;
    const earlier: ChatMessage[] = r.messages.map((m) => ({ id: m.id, role: m.role, text: m.text, ...(m.options?.length ? { options: m.options } : {}) }));
    const seen = new Set(earlier.map((m) => m.id));
    this.set({ messages: [...earlier, ...this.state.messages.filter((m) => !seen.has(m.id))].slice(-31) });
  }

  /** Every message goes to the library with the song (the song is saved first if needed). */
  private persistChat(m: Omit<ChatMessage, 'id'>) {
    const gen = this.gen;
    this.chatQueue = this.chatQueue
      .then(async () => {
        if (gen !== this.gen) return;
        const id = await this.ensureSongId();
        await api.addChat(id, { role: m.role, text: m.text.slice(0, 4000), options: m.options?.slice(0, 8).map((o) => o.slice(0, 200)) ?? null });
      })
      .catch(() => {
        if (gen !== this.gen || this.chatWarned) return;
        this.chatWarned = true;
        this.set({ notice: 'This conversation isn’t being saved right now.' });
      });
  }

  /** Poll a job until it settles; null if the song changed meanwhile. */
  private async follow(jobId: string, requestId: string, gen: number): Promise<ComposeJobView | null> {
    for (let i = 0; i < 400; i++) {
      await wait(i < 4 ? 600 : 1200);
      if (gen !== this.gen) return null;
      let j: ComposeJobView;
      try {
        j = await api.composeJob(jobId);
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) throw e;
        continue;
      }
      const p = this.state.pending;
      if (p && p.requestId === requestId && p.progress !== j.progress) this.set({ pending: { ...p, progress: j.progress } });
      if (j.status !== 'working') return j;
    }
    throw new ApiError('The composer took too long.', 504);
  }

  /** Turns a validated plan into a new version and puts it on the stage. */
  /** Adopts the composed plan; returns the musical-check errors when it can't. */
  private adoptPlan(job: ComposeJobView, prompt: string): string[] | null {
    const parsed = ArrangementPlan.safeParse(job.plan);
    const original = this.b.original;
    if (!parsed.success || !this.digest || !original) return [];
    const r = realisePlan(original, this.digest, parsed.data, this.lock());
    if (!r.ok) return r.errors;
    const v: ComposeVersion = {
      key: uid(),
      name: uniqueName(parsed.data.name, this.state.versions.map((x) => x.name)),
      savedId: null,
      plan: parsed.data,
      song: r.value.song,
      settings: { ...captureSettings(this.engine, this.active?.settings.keepSingingRhythm ?? false), seats: seatsOf(r.value.song) },
      prompt,
      models: job.models,
      drift: false,
      olderScore: false,
    };
    this.set({ versions: [...this.state.versions, v] });
    this.switchTo(v, { keepSettings: true });
    void this.autoSave(v);
    return null;
  }

  private async run(kind: Pending['kind'], firstProgress: string, prompt: string, post: (requestId: string, baseRevision: number) => Promise<{ jobId: string }>, again: () => void) {
    if (this.state.pending) return;
    const requestId = uid();
    const baseRevision = this.rev;
    const gen = this.gen;
    this.set({ failure: null, notice: null, pending: { requestId, progress: firstProgress, kind } });
    const done = () => {
      if (this.state.pending?.requestId === requestId) this.set({ pending: null });
    };
    let job: ComposeJobView | null;
    try {
      const { jobId } = await post(requestId, baseRevision);
      job = await this.follow(jobId, requestId, gen);
    } catch (e) {
      done();
      if (gen !== this.gen) return;
      const offline = !(e instanceof ApiError) || e.status === 0 || e.status >= 500;
      this.set({
        failure: {
          message: offline || !(e instanceof ApiError) ? 'The composer is offline right now. Your band, key and saved versions still work.' : e.message,
          details: [],
          retry: again,
        },
      });
      return;
    }
    done();
    if (!job || gen !== this.gen || job.requestId !== requestId || this.handled.has(job.requestId)) return;
    this.handled.add(job.requestId);
    this.settle(kind, job, prompt, again);
  }

  private settle(kind: Pending['kind'], job: ComposeJobView, prompt: string, again: () => void) {
    if (job.status === 'failed') {
      const err = job.error ?? { message: 'The composer couldn’t finish this request.', details: [] };
      this.set({ failure: { message: `${err.message} Your current version is still playing.`, details: err.details, retry: again } });
      return;
    }
    const action = SolAction.safeParse(job.action);
    if (kind === 'turn' && job.reply)
      this.say({ role: 'assistant', text: job.reply, options: action.success && action.data.type === 'clarify' ? action.data.options : undefined });
    if (!action.success) return;
    const a = action.data;
    const stale = this.rev !== job.baseRevision;
    if (a.type === 'arrange') {
      const rejected = this.adoptPlan(job, prompt);
      if (rejected) {
        this.set({ failure: { message: 'The new arrangement didn’t pass the musical checks here, so nothing changed.', details: rejected.slice(0, 8), retry: again } });
        return;
      }
      if (a.patch) this.applyPatch({ ...a.patch, version: null });
      this.set({ notice: job.repaired ? 'Ready. One spot needed a fix before it was playable.' : null });
    } else if (a.type === 'patchSettings') {
      if (stale) return this.set({ notice: 'Skipped that change: the song changed while I was answering. Ask again?' });
      if (this.applyPatch(a.patch).length) this.markUndo();
    } else if (a.type === 'chooseBand' && job.band) {
      if (stale) return this.set({ notice: 'Skipped the band change: something changed meanwhile.' });
      const seats = job.band.flatMap((x) => (isSeat(x.seat) ? [{ seat: x.seat, kind: x.instrument, muted: null, levelScale: null }] : []));
      if (this.applyPatch({ transposeBy: null, transposeTo: null, speed: null, guideLevel: null, keepSingingRhythm: null, version: null, seats }).length) this.markUndo();
    } else if (a.type === 'playback' && !stale) this.b.onPlayback(a.command, a.line);
  }

  private markUndo() {
    const ms = this.state.messages;
    const last = ms[ms.length - 1];
    if (last?.role === 'assistant') this.set({ messages: [...ms.slice(0, -1), { ...last, undo: true }] });
  }

  send = (message: string, history?: { role: 'user' | 'assistant'; text: string }[]) => {
    const text = message.trim().slice(0, 500);
    const digest = this.digest;
    if (!text || !digest || this.state.pending) return;
    const hist = (history ?? this.state.messages).slice(-8).map((m) => ({ role: m.role, text: m.text.slice(0, 400) }));
    if (!history) this.say({ role: 'user', text });
    void this.run(
      'turn',
      'Listening…',
      text,
      (requestId, baseRevision) =>
        api.composeTurn({ requestId, baseRevision, title: this.b.title.slice(0, 160), message: text, history: hist, state: this.turnState(), digest, lock: this.lock() }),
      () => this.send(text, hist)
    );
  };

  style = (id: StyleId) => {
    const digest = this.digest;
    if (!digest || this.state.pending) return;
    const st = STYLES[id];
    void this.run(
      'style',
      st.progress,
      st.brief,
      (requestId, baseRevision) => api.composeArrange({ requestId, baseRevision, style: id, digest, previous: null, lock: this.lock() }),
      () => this.style(id)
    );
  };

  // ── A/B: this line in Original, then the new version, twice each. ──
  private playLine(v: ComposeVersion) {
    this.switchTo(v, { keepSettings: true });
    const i = Math.max(0, v.song.timeline.phrases.findIndex((p) => p.id === this.cmpPhrase));
    this.engine.play(loopLines(v.song.timeline, i, i, 1));
  }

  startCompare = () => {
    const cur = this.active;
    const orig = this.state.versions.find((x) => x.key === ORIGINAL);
    if (!cur || !orig || cur.key === ORIGINAL) return;
    this.cmpPhrase = cur.song.timeline.phrases[this.b.lineIndex]?.id ?? null;
    this.cmp = { a: orig, b: cur, next: 'b', left: 3 };
    this.set({ compare: { showing: orig.name } });
    this.playLine(orig);
  };
  stopCompare = () => {
    this.endCompare();
    this.engine.stop();
  };
  private endCompare() {
    const c = this.cmp;
    this.cmp = null;
    if (c && this.state.activeKey !== c.b.key) this.switchTo(c.b, { keepSettings: true });
    this.set({ compare: null });
  }

  // ── Save / rename / duplicate / delete ──
  private ensureSongId(): Promise<string> {
    if (this.songId) return Promise.resolve(this.songId);
    const meta = getStageMeta();
    if (meta?.savedId) {
      this.songId = meta.savedId;
      return Promise.resolve(meta.savedId);
    }
    const gen = this.gen;
    this.ensuring ??= this.createSongId(gen).catch((e: unknown) => {
      if (gen === this.gen) this.ensuring = null;
      throw e;
    });
    return this.ensuring;
  }

  private async createSongId(gen: number): Promise<string> {
    const meta = getStageMeta();
    const original = this.b.original;
    if (!original) throw new ApiError('Nothing to save.', 400);
    const xml = original.isPractice ? new TextDecoder().decode(practiceBytes()) : (meta?.sourceXml ?? null);
    if (!xml) throw new ApiError('Save this song to your library first, then save its versions.', 400);
    const r = await api.saveSong({
      title: original.score.title || this.b.title || 'Untitled song',
      kind: 'import',
      jobId: null,
      musicxml: xml,
      corrections: [],
      passages: [],
      selectedGuide: null,
      band: null,
      tempo: null,
      needsReview: 0,
    });
    if (original.isPractice) localStorage.setItem(PRACTICE_KEY, r.id);
    if (meta) meta.savedId = r.id;
    if (gen === this.gen) this.songId = r.id;
    const list = await api.arrangements(r.id).catch(() => null);
    if (gen === this.gen) this.scoreRev = list?.songRevision ?? 1;
    return r.id;
  }

  /** A new take is kept in the library as soon as it plays. */
  private async autoSave(v: ComposeVersion) {
    const gen = this.gen;
    try {
      await this.storeVersion(v, v.name, v.settings, gen);
    } catch {
      if (gen === this.gen) this.set({ notice: `“${v.name}” isn’t saved yet. Tap Save to try again.` });
    }
  }

  save = async (name: string) => {
    const cur = this.active;
    if (!cur || this.state.saving) return;
    this.set({ saving: true, notice: null });
    try {
      const saved = await this.storeVersion(cur, name, captureSettings(this.engine, cur.settings.keepSingingRhythm), this.gen);
      this.set({ saving: false, notice: `Saved “${saved.name}”.` });
    } catch (e) {
      this.set({ saving: false, notice: e instanceof ApiError ? e.message : 'Couldn’t save right now.' });
    }
  };

  /** Writes a version to the library. A saved version is replaced, so it never lingers twice. */
  private async storeVersion(cur: ComposeVersion, name: string, settings: VersionSettings, gen: number): Promise<ComposeVersion> {
    {
      const id = await this.ensureSongId();
      const tl = cur.song.timeline;
      const clean = uniqueName(name, this.state.versions.filter((v) => v.key !== cur.key).map((v) => v.name));
      const { arrangement } = await api.saveArrangement(id, {
        name: clean,
        scoreRevision: Math.max(1, this.scoreRev),
        config: {
          schema: CONFIG_SCHEMA,
          engine: ENGINE_VERSION,
          prompt: cur.prompt?.slice(0, 600) ?? null,
          plan: cur.plan,
          lock: settings.keepSingingRhythm,
          settings,
          seed: 0,
          models: cur.models.slice(0, 6).map((m) => ({ task: m.task, model: m.model, effort: m.effort, prompt: m.prompt })),
          tempoMap: tl.tempo.map((t) => ({ q: toNumber(t.start), qpm: t.qpm })),
          meter: cur.plan ? cur.plan.meter : { beats: tl.beatsPerBar, beatType: cur.song.score.measures[0]?.time.beatType ?? 4 },
        },
        events: resolveEvents(cur.song),
      });
      const saved: ComposeVersion = { ...cur, key: arrangement.id, savedId: arrangement.id, name: arrangement.name, settings };
      if (gen !== this.gen) return saved;
      if (cur.savedId && cur.key !== ORIGINAL) void api.deleteArrangement(cur.savedId).catch(() => undefined);
      // Saving "Original" keeps Original and adds a named copy with these settings.
      const wasActive = this.state.activeKey === cur.key;
      const versions = cur.key === ORIGINAL ? [...this.state.versions, saved] : this.state.versions.map((v) => (v.key === cur.key ? saved : v));
      this.set({ versions, activeKey: wasActive ? saved.key : this.state.activeKey });
      if (wasActive) localStorage.setItem(ACTIVE_KEY(id), saved.key);
      return saved;
    }
  }

  rename = async (v: ComposeVersion, name: string) => {
    const clean = name.trim().slice(0, 60);
    if (!clean || clean === v.name) return;
    if (v.savedId) {
      const ok = await api.renameArrangement(v.savedId, clean).then(
        () => true,
        () => false
      );
      if (!ok) return this.set({ notice: 'Couldn’t rename right now.' });
    }
    this.set({ versions: this.state.versions.map((x) => (x.key === v.key ? { ...x, name: clean } : x)) });
  };

  duplicate = async (v: ComposeVersion) => {
    const name = uniqueName(`${v.name} copy`, this.state.versions.map((x) => x.name));
    if (!v.savedId) return this.set({ versions: [...this.state.versions, { ...v, key: uid(), name }] });
    const r = await api.duplicateArrangement(v.savedId, name).catch(() => null);
    if (!r) return this.set({ notice: 'Couldn’t duplicate right now.' });
    this.set({ versions: [...this.state.versions, { ...v, key: r.arrangement.id, savedId: r.arrangement.id, name: r.arrangement.name }] });
  };

  remove = async (v: ComposeVersion) => {
    if (v.key === ORIGINAL) return;
    if (v.savedId) {
      const ok = await api.deleteArrangement(v.savedId).then(
        () => true,
        () => false
      );
      if (!ok) return this.set({ notice: 'Couldn’t delete right now.' });
    }
    if (this.state.activeKey === v.key) {
      const orig = this.state.versions.find((x) => x.key === ORIGINAL);
      if (orig) this.switchTo(orig);
    }
    this.set({ versions: this.state.versions.filter((x) => x.key !== v.key) });
  };

  dismissFailure = () => this.set({ failure: null });
}

export function useCompose(engine: CarolokeEngine, bindings: ComposeBindings) {
  const [ctl] = useState(() => new ComposeController(engine));
  const state = useSyncExternalStore(ctl.subscribe, ctl.getSnapshot);
  useEffect(() => {
    ctl.bind(bindings);
  });
  useEffect(() => engine.subscribe(ctl.onEngine), [engine, ctl]);
  const active = state.versions.find((v) => v.key === state.activeKey) ?? state.versions[0] ?? null;
  return { ...state, active, ctl };
}

export type ComposeApi = ReturnType<typeof useCompose>;
