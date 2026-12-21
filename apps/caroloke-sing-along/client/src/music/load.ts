/** One pipeline for every score: import → normalize → compile → arrange. */
import { arrange, type Arrangement } from './arrangement/arrange';
import { compileTimeline, type PerformanceTimeline } from './performance/timeline';
import { PRACTICE_FILE_NAME, practiceBytes } from './practice/practiceEdition';
import { importScoreFile } from './score/parseMusicXml';
import type { Correction, Score } from './score/types';

export interface LoadedSong {
  score: Score;
  timeline: PerformanceTimeline;
  arrangement: Arrangement;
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
  return { score, timeline, arrangement: arrange(score, timeline), isPractice };
}

export function loadPracticeSong(): Promise<LoadedSong> {
  return loadSong(practiceBytes(), PRACTICE_FILE_NAME, [], true);
}
