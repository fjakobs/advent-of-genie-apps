// Presentation content for the six-slide "Santa's Reindeer vs. Electric Drones"
// keynote. Poll ids/types/option-ids mirror server/deck.ts (the source of truth
// for vote validation).

export type PollType = 'choice' | 'prediction' | 'slider' | 'final';

export interface PollOption {
  id: string;
  label: string;
  emoji: string;
  color: string;
}

export interface PollDef {
  id: string;
  type: PollType;
  question: string;
  options: PollOption[];
  min?: number;
  max?: number;
  lowLabel?: string;
  highLabel?: string;
}

export interface Slide {
  index: number;
  eyebrow: string;
  title: string;
  highlight?: string; // keyword rendered in accent inside the title
  subtitle: string;
  narrative?: string[];
  image: string;
  accent: string;
  poll?: PollDef;
  chart?: 'deliveries'; // renders the live delivery-telemetry diagram
}

export const COLORS = {
  evergreen: '#2E9E7B',
  lava: '#FF5A43',
  blue: '#5AA7D8',
  berry: '#D86B82',
  gold: '#E8B85A',
  ivory: '#FFF8EB',
};

export const SLIDES: Slide[] = [
  {
    index: 0,
    eyebrow: 'A Databricks Christmas Keynote',
    title: 'Reindeer vs. Electric Drones',
    highlight: 'Electric Drones',
    subtitle:
      "The future of Christmas delivery is on the table. Tonight, you are Santa's board of directors — and your votes decide what happens next.",
    image: '/slides/slide1.jpg',
    accent: COLORS.gold,
  },
  {
    index: 1,
    eyebrow: 'Act I · The Problem',
    title: "Santa's Delivery Crisis",
    highlight: 'Crisis',
    subtitle:
      'Every year the Nice List grows and the night stays exactly as long. Before we fix it, we need to agree on what is actually breaking.',
    image: '/slides/slide2.jpg',
    accent: COLORS.lava,
    poll: {
      id: 'challenge',
      type: 'choice',
      question: "What's Santa's biggest delivery challenge?",
      options: [
        { id: 'weather', label: 'Blizzards & brutal weather', emoji: '🌨️', color: COLORS.blue },
        { id: 'volume', label: 'Billions of gifts in one night', emoji: '📦', color: COLORS.lava },
        { id: 'nice-list', label: 'The ever-growing Nice List', emoji: '📜', color: COLORS.gold },
        { id: 'chimneys', label: 'Narrow chimneys & no-fly zones', emoji: '🏠', color: COLORS.evergreen },
      ],
    },
  },
  {
    index: 2,
    eyebrow: 'Act II · The Evidence',
    title: 'Reindeer Delivery Telemetry',
    highlight: 'Telemetry',
    subtitle:
      "Before the board decides, look at the record. Santa's flight logs — millions of real delivery runs — reveal exactly when and how far the fleet flies.",
    image: '/slides/slide7.jpg',
    accent: COLORS.blue,
    chart: 'deliveries',
  },
  {
    index: 3,
    eyebrow: 'Act III · Meet the Contenders',
    title: 'Tradition vs. Technology',
    highlight: 'Technology',
    subtitle: 'Two very different fleets. One magical night. Here is how they stack up.',
    narrative: [
      '🦌  Eight reindeer — zero charging, infinite magic, 100% proven for centuries.',
      '🚁  A drone swarm — thousands of units, GPS-perfect drops, powered by the Lakehouse.',
      '⚡  Reindeer run on hay and holiday spirit. Drones run on data and electricity.',
    ],
    image: '/slides/slide3.jpg',
    accent: COLORS.blue,
  },
  {
    index: 4,
    eyebrow: 'Act IV · The Great Race',
    title: 'The Great Delivery Race',
    highlight: 'Race',
    subtitle:
      'Before we run the simulation — make your prediction. Who crosses the finish line first on Christmas Eve?',
    image: '/slides/slide4.jpg',
    accent: COLORS.evergreen,
    poll: {
      id: 'race',
      type: 'prediction',
      question: 'Who will deliver faster: reindeer or drones?',
      options: [
        { id: 'reindeer', label: 'The Reindeer', emoji: '🦌', color: COLORS.evergreen },
        { id: 'drones', label: 'The Drones', emoji: '🚁', color: COLORS.blue },
      ],
    },
  },
  {
    index: 5,
    eyebrow: 'Act V · The Investment',
    title: 'Betting the Workshop Budget',
    highlight: 'Budget',
    subtitle:
      'Transformation costs toy coins. As the board, decide how boldly Santa should invest in a drone fleet.',
    image: '/slides/slide5.jpg',
    accent: COLORS.gold,
    poll: {
      id: 'invest',
      type: 'slider',
      question: 'How much should Santa invest in drones?',
      options: [],
      min: 0,
      max: 100,
      lowLabel: 'Keep the hay budget',
      highLabel: 'Bet the whole workshop',
    },
  },
  {
    index: 6,
    eyebrow: 'Act VI · The Decision',
    title: 'The Future of Christmas',
    highlight: 'Future',
    subtitle:
      'The board has heard the case. Cast the deciding vote — and we reveal the strategy that will carry Christmas forward.',
    image: '/slides/slide6.jpg',
    accent: COLORS.lava,
    poll: {
      id: 'decision',
      type: 'final',
      question: 'Should we replace the reindeer?',
      options: [
        { id: 'keep', label: 'Keep the Reindeer', emoji: '🦌', color: COLORS.evergreen },
        { id: 'allin', label: 'Go All-In on Drones', emoji: '🚀', color: COLORS.lava },
        { id: 'hybrid', label: 'Hybrid Fleet', emoji: '✨', color: COLORS.gold },
      ],
    },
  },
];

export const SLIDE_COUNT = SLIDES.length;

export function pollById(id: string): PollDef | undefined {
  for (const s of SLIDES) if (s.poll?.id === id) return s.poll;
  return undefined;
}
