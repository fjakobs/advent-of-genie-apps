import {
  Baby,
  BookOpen,
  Cpu,
  Dumbbell,
  Footprints,
  Gem,
  Gift,
  House,
  Music,
  Shirt,
  ShoppingBag,
  type LucideIcon,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  Baby,
  BookOpen,
  Cpu,
  Dumbbell,
  Footprints,
  Gem,
  Gift,
  House,
  Music,
  Shirt,
  ShoppingBag,
};

export function CategoryIcon({ name, className }: { name: string; className?: string }) {
  const Icon = ICONS[name] ?? Gift;
  return <Icon className={className} aria-hidden strokeWidth={1.75} />;
}
