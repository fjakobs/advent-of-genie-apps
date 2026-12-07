// Data for /: imported NOAA SWPC observations read from main.aogc_day_07 via the app's backend queries.
import { useAnalyticsQuery } from '@databricks/appkit-ui/react';
import { buildKp, buildSnapshots, type KpPoint, type ScaleSnapshot } from '@/lib/readiness';

export interface HomeData {
  loading: boolean;
  error: string | null;
  /** Scale snapshots, newest first. */
  snapshots: ScaleSnapshot[];
  latestSnapshot: ScaleSnapshot | null;
  /** Deduplicated Kp, oldest first (last 30 days of the import). */
  kpHistory: KpPoint[];
  latestKp: KpPoint | null;
  sourceUrls: string[];
}

export function useHomeData(): HomeData {
  const scales = useAnalyticsQuery('scale_snapshots', {});
  const kp = useAnalyticsQuery('kp_recent', {});

  {
    const snapshots = scales.data ? buildSnapshots(scales.data) : [];
    const kpHistory = kp.data ? buildKp(kp.data) : [];
    const urls = new Set<string>();
    for (const s of snapshots) if (s.sourceUrl) urls.add(s.sourceUrl);
    urls.add('https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json');
    const err = scales.error ?? kp.error;
    return {
      loading: scales.loading || kp.loading,
      error: err ? String(err) : null,
      snapshots,
      latestSnapshot: snapshots[0] ?? null,
      kpHistory,
      latestKp: kpHistory[kpHistory.length - 1] ?? null,
      sourceUrls: [...urls],
    };
  }
}
