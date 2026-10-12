import { useMemo, useState } from 'react';
import { useAnalyticsQuery, Card, CardContent, CardHeader, CardTitle, Badge, Button } from '@databricks/appkit-ui/react';
import { Map as MapIcon, X } from 'lucide-react';
import { useFilters } from '../lib/filters';
import { zoneFor, BOROUGH_ORDER } from '../lib/nycZones';
import { int, dec, minutes, compactUsd } from '../lib/format';
import { SectionHeading, QueryError, ChartSkeleton, EmptyState } from '../components/primitives';
import { DeliveryMap, BOROUGH_COLOR, type MapPoint } from '../components/DeliveryMap';

export function MapPage() {
  const { params } = useFilters();
  const destinations = useAnalyticsQuery('destinations', params);
  const [selectedZip, setSelectedZip] = useState<number | null>(null);

  const { points, offMap } = useMemo(() => {
    const rows = destinations.data ?? [];
    const pts: MapPoint[] = [];
    let off = 0;
    for (const r of rows) {
      // BIGINT/DOUBLE columns can arrive as strings over the wire — coerce.
      const deliveries = Number(r.deliveries);
      const meta = zoneFor(r.zip);
      if (!meta) {
        off += deliveries;
        continue;
      }
      pts.push({
        zip: r.zip,
        name: meta.name,
        borough: meta.borough,
        lat: meta.lat,
        lng: meta.lng,
        deliveries,
        avg_distance: Number(r.avg_distance),
        avg_minutes: Number(r.avg_minutes),
        total_cost: Number(r.total_cost),
      });
    }
    return { points: pts, offMap: off };
  }, [destinations.data]);

  const boroughTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const p of points) totals.set(p.borough, (totals.get(p.borough) ?? 0) + p.deliveries);
    return BOROUGH_ORDER.map((b) => ({ borough: b, deliveries: totals.get(b) ?? 0 })).filter((t) => t.deliveries > 0);
  }, [points]);

  const selected = selectedZip != null ? points.find((p) => p.zip === selectedZip) ?? null : null;

  return (
    <div className="space-y-8">
      <SectionHeading
        eyebrow="Delivery Map"
        title="Where the gifts land"
        description="Each glowing drop marks a destination neighborhood; bubble size is the number of gifts delivered there. Tap a neighborhood to inspect its delivery stats."
        icon={<MapIcon className="h-4 w-4" />}
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2 min-w-0">
          <CardHeader>
            <CardTitle>Christmas Eve delivery map</CardTitle>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              {BOROUGH_ORDER.map((b) => (
                <span key={b} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: BOROUGH_COLOR[b] }} aria-hidden />
                  {b}
                </span>
              ))}
            </div>
          </CardHeader>
          <CardContent>
            {destinations.error ? (
              <QueryError message={destinations.error} />
            ) : destinations.loading ? (
              <ChartSkeleton height={420} />
            ) : points.length > 0 ? (
              <>
                <DeliveryMap points={points} selectedZip={selectedZip} onSelect={setSelectedZip} />
                {offMap > 0 && (
                  <p className="mt-3 text-xs text-muted-foreground">
                    {int(offMap)} deliveries went to outer-city ZIP zones not plotted on this map.
                  </p>
                )}
              </>
            ) : (
              <EmptyState title="No destinations in this scope" description="Try widening the mission filters." />
            )}
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card className="min-w-0">
            <CardHeader>
              <CardTitle>Selected neighborhood</CardTitle>
            </CardHeader>
            <CardContent>
              {selected ? (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-lg font-bold text-foreground">{selected.name}</div>
                      <Badge variant="secondary">{selected.borough}</Badge>
                    </div>
                    <Button variant="ghost" size="icon" onClick={() => setSelectedZip(null)} aria-label="Clear selection">
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                  <dl className="grid grid-cols-2 gap-3">
                    <Stat label="Gifts delivered" value={int(selected.deliveries)} />
                    <Stat label="Avg sleigh distance" value={`${dec(selected.avg_distance, 1)} mi`} />
                    <Stat label="Avg delivery time" value={minutes(selected.avg_minutes)} />
                    <Stat label="Total cost" value={compactUsd(selected.total_cost)} />
                  </dl>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Select a drop on the map to see how many gifts landed there and how far the elves travelled.
                </p>
              )}
            </CardContent>
          </Card>

          <Card className="min-w-0">
            <CardHeader>
              <CardTitle>Gifts by borough</CardTitle>
            </CardHeader>
            <CardContent>
              {boroughTotals.length > 0 ? (
                <ul className="space-y-3">
                  {boroughTotals
                    .sort((a, b) => b.deliveries - a.deliveries)
                    .map((t) => {
                      const max = Math.max(...boroughTotals.map((x) => x.deliveries));
                      return (
                        <li key={t.borough}>
                          <div className="flex items-center justify-between text-sm">
                            <span className="inline-flex items-center gap-2 font-medium text-foreground">
                              <span className="h-2.5 w-2.5 rounded-full" style={{ background: BOROUGH_COLOR[t.borough] }} aria-hidden />
                              {t.borough}
                            </span>
                            <span className="aog-mono tabular-nums text-muted-foreground">{int(t.deliveries)}</span>
                          </div>
                          <div className="mt-1 h-2 rounded-full bg-muted overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{ width: `${(t.deliveries / max) * 100}%`, background: BOROUGH_COLOR[t.borough] }}
                            />
                          </div>
                        </li>
                      );
                    })}
                </ul>
              ) : (
                <EmptyState title="No borough activity" />
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border bg-card p-3">
      <dt className="text-[11px] font-bold uppercase tracking-[0.08em] text-muted-foreground">{label}</dt>
      <dd className="mt-1 aog-mono text-lg font-bold tabular-nums text-foreground">{value}</dd>
    </div>
  );
}
