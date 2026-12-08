// Authoritative server-side description of the keynote deck and its polls.
// The client (client/src/deck.ts) mirrors these ids/types for presentation.
// Slides are 0-indexed here (slide 1 in the story = index 0).

export type PollType = 'choice' | 'prediction' | 'slider' | 'final';

export interface PollConfig {
  id: string;
  slide: number; // 0-based slide index this poll belongs to
  type: PollType;
  optionIds: string[]; // empty for slider
  min?: number;
  max?: number;
}

export const SLIDE_COUNT = 7;

export const POLLS: Record<string, PollConfig> = {
  challenge: {
    id: 'challenge',
    slide: 1,
    type: 'choice',
    optionIds: ['weather', 'volume', 'nice-list', 'chimneys'],
  },
  race: {
    id: 'race',
    slide: 4,
    type: 'prediction',
    optionIds: ['reindeer', 'drones'],
  },
  invest: {
    id: 'invest',
    slide: 5,
    type: 'slider',
    optionIds: [],
    min: 0,
    max: 100,
  },
  decision: {
    id: 'decision',
    slide: 6,
    type: 'final',
    optionIds: ['keep', 'allin', 'hybrid'],
  },
};

export const POLL_LIST = Object.values(POLLS);

export function pollForSlide(slide: number): PollConfig | undefined {
  return POLL_LIST.find((p) => p.slide === slide);
}
