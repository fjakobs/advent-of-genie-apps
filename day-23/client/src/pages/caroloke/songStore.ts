import type { LoadedSong } from '@/music/load';

export type StageSource = 'practice' | 'scan' | 'import' | 'saved';

export interface StageMeta {
  source: StageSource;
  /** Saved song id (per-user storage), when saved. */
  savedId: string | null;
  /** Instrument choice saved with this score revision. */
  band: { seat: string; instrument: string }[] | null;
  /** Passages the singer hasn't reviewed yet. */
  needsReview: number;
  tempoSuggested: boolean;
  /** Uncompressed MusicXML of an opened file, so Compose can save it to the library. */
  sourceXml?: string;
}

/** The song open on the stage, so the printable sheet shows the same score. */
let current: LoadedSong | null = null;
let meta: StageMeta | null = null;
export const setCurrentSong = (s: LoadedSong, m?: StageMeta) => {
  current = s;
  meta = m ?? { source: s.isPractice ? 'practice' : 'import', savedId: null, band: null, needsReview: 0, tempoSuggested: false };
};
export const getCurrentSong = () => current;
export const getStageMeta = () => meta;
