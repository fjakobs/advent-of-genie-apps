import { Zap, Gauge, Gem, type LucideIcon } from 'lucide-react';

export type TierId = 'turbo' | 'balanced' | 'deluxe';

export interface TierOption {
  id: TierId;
  label: string;
  hint: string;
  icon: LucideIcon;
}

/** Mirrors MODEL_TIERS in server/imageGeneration.ts. */
export const TIERS: TierOption[] = [
  { id: 'turbo', label: 'Turbo', hint: 'Fastest · ~25s', icon: Zap },
  { id: 'balanced', label: 'Balanced', hint: 'More detail · ~45s', icon: Gauge },
  { id: 'deluxe', label: 'Deluxe', hint: 'Gemini Nano Banana · ~25s', icon: Gem },
];
