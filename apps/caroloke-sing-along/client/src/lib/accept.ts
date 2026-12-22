/** Accepting a score: compile it, save it per user, hand it to the stage. */
import { loadSong, type LoadedSong } from '@/music/load';
import type { Correction } from '@/music/score/types';
import { setCurrentSong, type StageMeta } from '@/pages/caroloke/songStore';
import { api } from './api';

const enc = new TextEncoder();

export function bandFeatures(song: LoadedSong) {
  const tl = song.timeline;
  const byPart = new Map<string, number[]>();
  for (const e of tl.events) {
    if (e.percussion) continue;
    const a = byPart.get(e.partId) ?? [];
    a.push(e.midi);
    byPart.set(e.partId, a);
  }
  const parts = [...byPart.entries()].slice(0, 12).map(([id, ms]) => {
    const low = Math.min(...ms);
    const high = Math.max(...ms);
    const avg = ms.reduce((s, m) => s + m, 0) / ms.length;
    const role = id === tl.melody.partId ? 'melody' : avg < 52 ? 'bass' : 'harmony';
    return { role, low, high };
  });
  const m0 = song.score.measures[0];
  return {
    melodyLow: tl.range.min,
    melodyHigh: tl.range.max,
    parts,
    meter: `${m0?.time.beats ?? 4}/${m0?.time.beatType ?? 4}`,
    qpm: Math.min(320, Math.max(20, tl.tempo[0]?.qpm ?? 100)),
    melodyOnly: song.arrangement.melodyOnly,
    modeMinor: false,
    seats: song.arrangement.tracks.map((t) => t.seat),
  };
}

export interface AcceptInput {
  musicxml: string;
  title: string;
  kind: 'scan' | 'import';
  jobId: string | null;
  passages: unknown[];
  corrections: Correction[];
  tempo: unknown;
  needsReview: number;
  tempoSuggested: boolean;
}

/** The song's name (typed, read from the sheet, or renamed) wins over the title inside the file. */
function named(song: LoadedSong, title: string | null | undefined): LoadedSong {
  const t = title?.trim();
  return t && t !== song.score.title ? { ...song, score: { ...song.score, title: t } } : song;
}

/** Compiles first (a broken score never reaches the stage), then saves; saving is best-effort. */
export async function acceptScore(input: AcceptInput): Promise<{ song: LoadedSong; meta: StageMeta; saveError: string | null }> {
  const song = named(await loadSong(enc.encode(input.musicxml), `${input.title || 'song'}.musicxml`, input.corrections), input.title);
  let savedId: string | null = null;
  let saveError: string | null = null;
  try {
    savedId = (
      await api.saveSong({
        title: input.title || song.score.title || 'Untitled song',
        kind: input.kind,
        jobId: input.jobId,
        musicxml: input.musicxml,
        corrections: input.corrections,
        passages: input.passages,
        selectedGuide: `${song.timeline.melody.partId}:${song.timeline.melody.voice}`,
        band: null,
        tempo: input.tempo,
        needsReview: input.needsReview,
      })
    ).id;
  } catch (e) {
    saveError = e instanceof Error ? e.message : 'Not saved';
  }
  const meta: StageMeta = { source: input.kind, savedId, band: null, needsReview: input.needsReview, tempoSuggested: input.tempoSuggested };
  setCurrentSong(song, meta);
  return { song, meta, saveError };
}

export async function openSaved(id: string): Promise<LoadedSong> {
  const r = await api.song(id);
  const corrections = Array.isArray(r.corrections) ? r.corrections : [];
  const song = named(await loadSong(enc.encode(r.musicxml), `${r.title}.musicxml`, corrections), r.title);
  const band = Array.isArray(r.band) ? r.band : null;
  const pending = Array.isArray(r.passages) ? r.passages.filter((p) => p.status === 'unresolved').length : 0;
  setCurrentSong(song, { source: 'saved', savedId: id, band, needsReview: pending, tempoSuggested: r.tempo?.kind === 'suggested' });
  return song;
}
