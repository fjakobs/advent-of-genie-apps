import { Flame, Store, Gift, Mountain, TreePine, Building2, Shuffle, type LucideIcon } from 'lucide-react';

export interface SceneOption {
  id: string;
  label: string;
  blurb: string;
  icon: LucideIcon;
  gradient: string;
}

/** Kept in sync with SCENES in server/imageGeneration.ts (plus a random option). */
export const SCENES: SceneOption[] = [
  {
    id: 'random',
    label: 'Surprise Me',
    blurb: 'Random festive scene',
    icon: Shuffle,
    gradient: 'linear-gradient(135deg, #ff725f, #e8b85a)',
  },
  {
    id: 'cozy-cabin',
    label: 'Cozy Cabin',
    blurb: 'Crackling fireplace & stockings',
    icon: Flame,
    gradient: 'linear-gradient(135deg, #a63c50, #e8b85a)',
  },
  {
    id: 'snowy-market',
    label: 'Snowy Market',
    blurb: 'European Christmas market',
    icon: Store,
    gradient: 'linear-gradient(135deg, #176b53, #38b48c)',
  },
  {
    id: 'north-pole',
    label: 'North Pole',
    blurb: "Santa's toy workshop",
    icon: Gift,
    gradient: 'linear-gradient(135deg, #ff3621, #ffd27f)',
  },
  {
    id: 'ski-lodge',
    label: 'Ski Lodge',
    blurb: 'Alpine après-ski vibes',
    icon: Mountain,
    gradient: 'linear-gradient(135deg, #245d80, #9fd4e8)',
  },
  {
    id: 'enchanted-forest',
    label: 'Enchanted Forest',
    blurb: 'Fairy-lit snowy pines',
    icon: TreePine,
    gradient: 'linear-gradient(135deg, #10513f, #e8b85a)',
  },
  {
    id: 'rooftop-lights',
    label: 'City Rooftop',
    blurb: 'Festive skyline glow',
    icon: Building2,
    gradient: 'linear-gradient(135deg, #0b2026, #ff725f)',
  },
];
