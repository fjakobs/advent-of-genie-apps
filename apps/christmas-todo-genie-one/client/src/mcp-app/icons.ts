import { Gift, Plane, Star, TreePine, Users, UtensilsCrossed } from 'lucide-react';
import type { Category } from '../pages/home/data';

export const categoryIcons: Record<Category, typeof Gift> = {
  Gifts: Gift,
  Food: UtensilsCrossed,
  Decorations: TreePine,
  Travel: Plane,
  Family: Users,
  Other: Star,
};
