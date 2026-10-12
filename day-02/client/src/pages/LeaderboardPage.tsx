import { useMemo, useState } from 'react';
import {
  useAnalyticsQuery,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Badge,
  ToggleGroup,
  ToggleGroupItem,
} from '@databricks/appkit-ui/react';
import { Trophy, Gift, Route, Gauge, DollarSign } from 'lucide-react';
import { useFilters } from '../lib/filters';
import { zoneName } from '../lib/nycZones';
import { int, dec, compact, compactUsd, usd, minutes } from '../lib/format';
import { SectionHeading, QueryError, ChartSkeleton, EmptyState } from '../components/primitives';
import { BOROUGH_COLOR } from '../components/DeliveryMap';

type Metric = 'deliveries' | 'total_distance' | 'avg_speed_mph' | 'total_cost';

const METRICS: { id: Metric; label: string; icon: typeof Gift }[] = [
  { id: 'deliveries', label: 'Deliveries', icon: Gift },
  { id: 'total_distance', label: 'Distance', icon: Route },
  { id: 'avg_speed_mph', label: 'Efficiency', icon: Gauge },
  { id: 'total_cost', label: 'Cost', icon: DollarSign },
];

export function LeaderboardPage() {
  const { params, hourParams } = useFilters();
  const zones = useAnalyticsQuery('leaderboard_zones', params);
  const boroughs = useAnalyticsQuery('leaderboard_boroughs', hourParams);
  const [metric, setMetric] = useState<Metric>('deliveries');

  const ranked = useMemo(() => {
    const rows = [...(zones.data ?? [])];
    rows.sort((a, b) => Number(b[metric]) - Number(a[metric]));
    return rows;
  }, [zones.data, metric]);

  const boroughMax = Math.max(1, ...(boroughs.data ?? []).map((b) => b.deliveries));

  return (
    <div className="space-y-8">
      <SectionHeading
        eyebrow="Elf Team Leaderboard"
        title="Who's winning Christmas?"
        description="Delivery territories ranked by output. Switch the ranking metric to crown teams on volume, distance, sleigh efficiency, or cost."
        icon={<Trophy className="h-4 w-4" />}
      />

      <Card>
        <CardHeader>
          <CardTitle>Borough company standings</CardTitle>
          <p className="text-sm text-muted-foreground">Total gifts dispatched per departure borough</p>
        </CardHeader>
        <CardContent>
          {boroughs.error ? (
            <QueryError message={boroughs.error} />
          ) : boroughs.loading ? (
            <ChartSkeleton height={160} />
          ) : boroughs.data && boroughs.data.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-4">
              {[...boroughs.data]
                .filter((b) => b.borough !== 'Other')
                .sort((a, b) => b.deliveries - a.deliveries)
                .map((b, i) => (
                  <div key={b.borough}>
                    <div className="flex items-center justify-between text-sm mb-1">
                      <span className="inline-flex items-center gap-2 font-semibold text-foreground">
                        <span className="aog-mono text-muted-foreground">#{i + 1}</span>
                        <span className="h-2.5 w-2.5 rounded-full" style={{ background: BOROUGH_COLOR[b.borough] }} aria-hidden />
                        {b.borough}
                      </span>
                      <span className="aog-mono tabular-nums text-muted-foreground">
                        {int(b.deliveries)} · {compact(b.total_distance)} mi · {dec(b.avg_speed_mph)} mph
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${(b.deliveries / boroughMax) * 100}%`, background: BOROUGH_COLOR[b.borough] }}
                      />
                    </div>
                  </div>
                ))}
            </div>
          ) : (
            <EmptyState title="No borough activity in this scope" />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>Territory leaderboard</CardTitle>
            <ToggleGroup
              type="single"
              value={metric}
              onValueChange={(v) => v && setMetric(v as Metric)}
              variant="outline"
              size="sm"
            >
              {METRICS.map(({ id, label, icon: Icon }) => (
                <ToggleGroupItem key={id} value={id} aria-label={`Rank by ${label}`}>
                  <Icon className="h-4 w-4" />
                  <span className="hidden sm:inline">{label}</span>
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
          <p className="text-sm text-muted-foreground">
            Top departure depots (ZIP zones with 10+ deliveries), ranked by{' '}
            {METRICS.find((m) => m.id === metric)?.label.toLowerCase()}.
          </p>
        </CardHeader>
        <CardContent>
          {zones.error ? (
            <QueryError message={zones.error} />
          ) : zones.loading ? (
            <ChartSkeleton height={360} />
          ) : ranked.length > 0 ? (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12">#</TableHead>
                    <TableHead>Elf territory</TableHead>
                    <TableHead className="text-right">Gifts</TableHead>
                    <TableHead className="text-right">Distance (mi)</TableHead>
                    <TableHead className="text-right">Avg speed</TableHead>
                    <TableHead className="text-right">Avg time</TableHead>
                    <TableHead className="text-right">Total cost</TableHead>
                    <TableHead className="text-right">Avg cost</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ranked.map((r, i) => (
                    <TableRow key={r.zip} className={i < 3 ? 'bg-accent/40' : undefined}>
                      <TableCell>
                        {i < 3 ? (
                          <span className="inline-flex items-center gap-1 font-bold text-foreground">
                            <Trophy className="h-3.5 w-3.5 text-warning" />
                            {i + 1}
                          </span>
                        ) : (
                          <span className="aog-mono text-muted-foreground">{i + 1}</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="font-semibold text-foreground">{zoneName(r.zip)}</div>
                        <Badge variant="outline" className="mt-0.5 text-[11px]">
                          {r.borough}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right aog-mono tabular-nums">{int(r.deliveries)}</TableCell>
                      <TableCell className="text-right aog-mono tabular-nums">{int(r.total_distance)}</TableCell>
                      <TableCell className="text-right aog-mono tabular-nums">{dec(r.avg_speed_mph)} mph</TableCell>
                      <TableCell className="text-right aog-mono tabular-nums">{minutes(r.avg_minutes)}</TableCell>
                      <TableCell className="text-right aog-mono tabular-nums">{compactUsd(r.total_cost)}</TableCell>
                      <TableCell className="text-right aog-mono tabular-nums">{usd(r.avg_cost, 2)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <EmptyState title="No territories in this scope" description="Try widening the mission filters." />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
