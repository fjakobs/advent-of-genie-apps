import { useState } from 'react';
import {
  useAnalyticsQuery,
  LineChart,
  BarChart,
  HeatmapChart,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ToggleGroup,
  ToggleGroupItem,
  Badge,
} from '@databricks/appkit-ui/react';
import { BarChart3, Gift, Timer, Route, DollarSign } from 'lucide-react';
import { useFilters } from '../lib/filters';
import { int, dec, minutes, compactUsd } from '../lib/format';
import { SectionHeading, QueryError, ChartSkeleton, EmptyState } from '../components/primitives';

type HourMetric = 'deliveries' | 'avg_minutes' | 'avg_distance' | 'total_cost';

const HOUR_METRICS: { id: HourMetric; label: string; icon: typeof Gift }[] = [
  { id: 'deliveries', label: 'Deliveries', icon: Gift },
  { id: 'avg_minutes', label: 'Avg time', icon: Timer },
  { id: 'avg_distance', label: 'Avg distance', icon: Route },
  { id: 'total_cost', label: 'Cost', icon: DollarSign },
];

export function AnalyticsPage() {
  const { params, hourParams, borough, setBorough } = useFilters();
  const hourly = useAnalyticsQuery('hourly', params);
  const distance = useAnalyticsQuery('distance_buckets', params);
  const duration = useAnalyticsQuery('duration_buckets', params);
  const heatmap = useAnalyticsQuery('heatmap_hour_borough', hourParams);
  const [hourMetric, setHourMetric] = useState<HourMetric>('deliveries');

  const hourFormatter = (v: string | number) => {
    const num = Number(v);
    if (hourMetric === 'total_cost') return compactUsd(num);
    if (hourMetric === 'avg_minutes') return minutes(num);
    if (hourMetric === 'avg_distance') return `${dec(num, 1)} mi`;
    return int(num);
  };

  return (
    <div className="space-y-8">
      <SectionHeading
        eyebrow="Delivery Analytics"
        title="Patterns in the sleigh traffic"
        description="Explore how deliveries flow by hour, distance, and duration. The mission filters above apply to every chart; click a borough in the heatmap to drill in."
        icon={<BarChart3 className="h-4 w-4" />}
      />

      <Card>
        <CardHeader className="gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Delivery rhythm by hour</CardTitle>
              <p className="text-sm text-muted-foreground">How the chosen measure moves across the night</p>
            </div>
            <ToggleGroup
              type="single"
              value={hourMetric}
              onValueChange={(v) => v && setHourMetric(v as HourMetric)}
              variant="outline"
              size="sm"
            >
              {HOUR_METRICS.map(({ id, label, icon: Icon }) => (
                <ToggleGroupItem key={id} value={id} aria-label={label}>
                  <Icon className="h-4 w-4" />
                  <span className="hidden sm:inline">{label}</span>
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        </CardHeader>
        <CardContent>
          {hourly.error ? (
            <QueryError message={hourly.error} />
          ) : hourly.loading ? (
            <ChartSkeleton height={300} />
          ) : hourly.data && hourly.data.length > 0 ? (
            <LineChart
              data={hourly.data}
              xKey="hour_label"
              yKey={hourMetric}
              height={300}
              showSymbol
              colorPalette="categorical"
              valueFormatter={hourFormatter}
              ariaLabel={`${HOUR_METRICS.find((m) => m.id === hourMetric)?.label} by hour`}
            />
          ) : (
            <EmptyState title="No deliveries in this scope" description="Try widening the mission filters." />
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Sleigh distance spread</CardTitle>
            <p className="text-sm text-muted-foreground">Deliveries grouped by distance travelled</p>
          </CardHeader>
          <CardContent>
            {distance.error ? (
              <QueryError message={distance.error} />
            ) : distance.loading ? (
              <ChartSkeleton height={280} />
            ) : distance.data && distance.data.length > 0 ? (
              <BarChart
                data={distance.data}
                xKey="band"
                yKey="deliveries"
                height={280}
                colorPalette="categorical"
                valueFormatter={(v) => int(v)}
                ariaLabel="Deliveries by distance band"
              />
            ) : (
              <EmptyState title="No data in this scope" />
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Delivery time spread</CardTitle>
            <p className="text-sm text-muted-foreground">Deliveries grouped by minutes on the clock</p>
          </CardHeader>
          <CardContent>
            {duration.error ? (
              <QueryError message={duration.error} />
            ) : duration.loading ? (
              <ChartSkeleton height={280} />
            ) : duration.data && duration.data.length > 0 ? (
              <BarChart
                data={duration.data}
                xKey="band"
                yKey="deliveries"
                height={280}
                colorPalette="categorical"
                valueFormatter={(v) => int(v)}
                ariaLabel="Deliveries by duration band"
              />
            ) : (
              <EmptyState title="No data in this scope" />
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Rush map · hour × borough</CardTitle>
              <p className="text-sm text-muted-foreground">
                Deliveries by departure borough and hour. Click a cell to focus that borough.
              </p>
            </div>
            {borough !== 'All' && <Badge variant="secondary">Focused: {borough}</Badge>}
          </div>
        </CardHeader>
        <CardContent>
          {heatmap.error ? (
            <QueryError message={heatmap.error} />
          ) : heatmap.loading ? (
            <ChartSkeleton height={300} />
          ) : heatmap.data && heatmap.data.length > 0 ? (
            <HeatmapChart
              data={heatmap.data}
              xKey="hour_label"
              yAxisKey="borough"
              yKey="deliveries"
              height={300}
              colorPalette="sequential"
              valueFormatter={(v) => int(v)}
              ariaLabel="Heatmap of deliveries by hour and borough"
              onDataClick={(d) => {
                const b = typeof d.y === 'string' ? d.y : null;
                if (b === 'Manhattan' || b === 'Brooklyn' || b === 'Queens' || b === 'Bronx') {
                  setBorough(borough === b ? 'All' : b);
                }
              }}
            />
          ) : (
            <EmptyState title="No data in this scope" />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
