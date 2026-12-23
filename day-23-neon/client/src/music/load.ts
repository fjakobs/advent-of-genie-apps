/** One pipeline for every score: import → normalize → compile → arrange. */
import { arrange, type Arrangement } from './arrangement/arrange';
import { compileTimeline, type PerformanceTimeline } from './performance/timeline';
import { PRACTICE_FILE_NAME, practiceBytes } from './practice/practiceEdition';
import { importScoreFile } from './score/parseMusicXml';
import { performSong } from './perform/perform';
import { DEFAULT_PERFORM_STYLE } from '../../../shared/perform/plan';
import type { Correction, Score } from './score/types';

export interface LoadedSong {
  score: Score;
  timeline: PerformanceTimeline;
  arrangement: Arrangement;
  /** Melody-only songs: the arrangement before a performance style was applied. */
  originalArrangement?: Arrangement;
  isPractice: boolean;
}

export async function loadSong(
  bytes: Uint8Array,
  fileName: string,
  corrections: readonly Correction[] = [],
  isPractice = false
): Promise<LoadedSong> {
  const score = await importScoreFile(bytes, fileName, corrections);
  const timeline = compileTimeline(score);
  if (timeline.events.length === 0) throw new Error('This score has no playable notes.');
  const song: LoadedSong = { score, timeline, arrangement: arrange(score, timeline), isPractice };
  // Melody-only songs are played, not just sounded: the default piano performance.
  return song.arrangement.melodyOnly ? performSong(song, DEFAULT_PERFORM_STYLE, null) : song;
}

export function loadPracticeSong(): Promise<LoadedSong> {
  return loadSong(practiceBytes(), PRACTICE_FILE_NAME, [], true);
}
