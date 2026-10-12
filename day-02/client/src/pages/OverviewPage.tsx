import { useAnalyticsQuery, AreaChart, BarChart, Card, CardContent, CardHeader, CardTitle } from '@databricks/appkit-ui/react';
import { Gift, Route, Timer, DollarSign, Gauge, MapPinned } from 'lucide-react';
import { useFilters } from '../lib/filters';
import { zoneName } from '../lib/nycZones';
import { int, dec, compact, compactUsd, usd, minutes } from '../lib/format';
import { KpiCard, SectionHeading, QueryError, ChartSkeleton, EmptyState } from '../components/primitives';

export function OverviewPage() {
  const { params, borough, band } = useFilters();

  const kpi = useAnalyticsQuery('kpis', params);
  const hourly = useAnalyticsQuery('hourly', params);
  const destinations = useAnalyticsQuery('destinations', params);

  const row = kpi.data?.[0];
  const topDest = destinations.data?.[0];

  const destChartData = (destinations.data ?? []).slice(0, 10).map((d) => ({
    destination: zoneName(d.zip),
    deliveries: d.deliveries,
  }));

  const scopeLabel = `${borough === 'All' ? 'All territories' : borough} · ${band.label}`;

  return (
    <div className="space-y-12">
      <section>
        <SectionHeading
          eyebrow="Mission Overview"
          title="The night at a glance"
          description={`Live tally of Santa's outsourced Christmas Eve run. Scope: ${scopeLabel}.`}
          icon={<Gauge className="h-4 w-4" />}
        />

        {kpi.error ? (
          <QueryError message={kpi.error} />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
            <KpiCard
              label="Gifts delivered"
              value={row ? compact(row.total_deliveries) : '—'}
              sub={row ? `${int(row.total_deliveries)} completed deliveries` : undefined}
              loading={kpi.loading}
              accent
              icon={<Gift className="h-4 w-4" />}
            />
            <KpiCard
              label="Sleigh distance"
              value={row ? compact(row.total_distance) : '—'}
              unit="mi"
              sub={row ? `${dec(row.avg_distance, 2)} mi per delivery` : undefined}
              loading={kpi.loading}
              icon={<Route className="h-4 w-4" />}
            />
            <KpiCard
              label="Avg delivery time"
              value={row ? minutes(row.avg_minutes) : '—'}
              sub={row ? `${dec(row.avg_speed_mph)} mph avg sleigh speed` : undefined}
              loading={kpi.loading}
              icon={<Timer className="h-4 w-4" />}
            />
            <KpiCard
              label="Total delivery cost"
              value={row ? compactUsd(row.total_cost) : '—'}
              sub={row ? `${usd(row.avg_cost, 2)} per delivery` : undefined}
              loading={kpi.loading}
              icon={<DollarSign className="h-4 w-4" />}
            />
            <KpiCard
              label="Territories reached"
              value={row ? int(row.territories) : '—'}
              unit="zones"
              sub="Distinct drop-off neighborhoods"
              loading={kpi.loading}
              icon={<MapPinned className="h-4 w-4" />}
            />
            <KpiCard
              label="Busiest destination"
              value={topDest ? zoneName(topDest.zip) : '—'}
              sub={topDest ? `${int(topDest.deliveries)} gifts delivered` : undefined}
              loading={destinations.loading}
              text
              icon={<Gift className="h-4 w-4" />}
            />
          </div>
        )}
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Delivery wave through the night</CardTitle>
            <p className="text-sm text-muted-foreground">Completed deliveries by hour of the operation</p>
          </CardHeader>
          <CardContent>
            {hourly.error ? (
              <QueryError message={hourly.error} />
            ) : hourly.loading ? (
              <ChartSkeleton height={300} />
            ) : hourly.data && hourly.data.length > 0 ? (
              <AreaChart
                data={hourly.data}
                xKey="hour_label"
                yKey="deliveries"
                height={300}
                colorPalette="categorical"
                showSymbol
                ariaLabel="Deliveries by hour of day"
              />
            ) : (
              <EmptyState title="No deliveries in this scope" description="Try widening the mission filters." />
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Busiest destinations</CardTitle>
            <p className="text-sm text-muted-foreground">Top 10 neighborhoods receiving gifts</p>
          </CardHeader>
          <CardContent>
            {destinations.error ? (
              <QueryError message={destinations.error} />
            ) : destinations.loading ? (
              <ChartSkeleton height={320} />
            ) : destChartData.length > 0 ? (
              <BarChart
                data={destChartData}
                xKey="destination"
                yKey="deliveries"
                orientation="horizontal"
                height={320}
                colorPalette="categorical"
                valueFormatter={(v) => int(v)}
                ariaLabel="Top destination neighborhoods by deliveries"
              />
            ) : (
              <EmptyState title="No destinations in this scope" />
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
