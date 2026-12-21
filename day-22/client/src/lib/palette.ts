// Star colors for the 14 clusters, spread around the hue wheel by the golden angle so neighbors differ.
// Canvas drawing needs concrete color strings; these are built from hue numbers only.

export function clusterHue(clusterId: number | null): number {
  if (clusterId == null) return 220;
  return Math.round((28 + clusterId * 137.508) % 360);
}

export function starColor(clusterId: number | null, alpha = 1): string {
  if (clusterId == null) return `hsl(220 25% 90% / ${alpha})`;
  return `hsl(${clusterHue(clusterId)} 80% 72% / ${alpha})`;
}

export function labelColor(clusterId: number | null, alpha = 1): string {
  if (clusterId == null) return `hsl(220 20% 85% / ${alpha})`;
  return `hsl(${clusterHue(clusterId)} 85% 82% / ${alpha})`;
}

export const GOLD = (alpha = 1) => `hsl(40 100% 75% / ${alpha})`;
export const IVORY = (alpha = 1) => `hsl(42 60% 94% / ${alpha})`;
export const NIGHT = (alpha = 1) => `hsl(232 60% 6% / ${alpha})`;
