import { useState } from 'react';
import {
  useAnalyticsQuery,
  Card,
  CardContent,
  ToggleGroup,
  ToggleGroupItem,
  Badge,
  Alert,
  AlertDescription,
} from '@databricks/appkit-ui/react';
import { sql } from '@databricks/appkit-ui/js';
import { Snowflake, Timer, DollarSign, Route, Turtle, ArrowRight, Info } from 'lucide-react';
import { useFilters } from '../lib/filters';
import { zoneName } from '../lib/nycZones';
import { int, dec, minutes, usd } from '../lib/format';
import { SectionHeading, QueryError, ChartSkeleton, EmptyState } from '../components/primitives';

type ChaosMetric = 'time' | 'cost' | 'distance' | 'crawl';

const CHAOS: {
  id: ChaosMetric;
  label: string;
  icon: typeof Timer;
  blurb: string;
}[] = [
  { id: 'time', label: 'Slowest deliveries', icon: Timer, blurb: 'The gift runs that took half the night.' },
  { id: 'cost', label: 'Priciest deliveries', icon: DollarSign, blurb: 'Where the Christmas budget took the biggest hit.' },
  { id: 'distance', label: 'Longest hauls', icon: Route, blurb: 'Epic cross-city sleigh marathons.' },
  { id: 'crawl', label: 'Traffic crawls', icon: Turtle, blurb: 'Barely-moving sleighs stuck in the snow.' },
];

function caption(metric: ChaosMetric, rank: number): string {
  const topLines: Record<ChaosMetric, string[]> = {
    time: ['Stuck in chimney gridlock', 'The reindeer took a nap mid-route', 'Lost in a snowstorm detour'],
    cost: ['Premium gift-wrap surcharge applied', 'Paid in solid gold tinsel', 'Deluxe white-glove delivery'],
    distance: ['A borough-to-borough sleigh marathon', 'Practically a trip back to the North Pole', 'The scenic route past every rooftop'],
    crawl: ['A reindeer stuck behind a snowplow', 'Slower than a melting snowman', 'Walking pace with a full sack'],
  };
  const lines = topLines[metric];
  return lines[rank] ?? lines[lines.length - 1];
}

export function ChaosPage() {
  const { params } = useFilters();
  const [metric, setMetric] = useState<ChaosMetric>('time');
  const chaos = useAnalyticsQuery('chaos', { ...params, metric: sql.string(metric) });

  const active = CHAOS.find((c) => c.id === metric)!;
  const rows = chaos.data ?? [];

  const primaryValue = (r: (typeof rows)[number]): string => {
    switch (metric) {
      case 'time':
        return minutes(r.minutes);
      case 'cost':
        return usd(r.fare_amount, 2);
      case 'distance':
        return `${dec(r.trip_distance, 1)} mi`;
      case 'crawl':
        return `${dec(r.speed_mph)} mph`;
    }
  };

  return (
    <div className="space-y-8">
      <SectionHeading
        eyebrow="Christmas Chaos"
        title="The night's wildest deliveries"
        description="Every operation has a few sleigh rides that go spectacularly off-script. Here are the outliers — real deliveries from the data, flagged for their extremes."
        icon={<Snowflake className="h-4 w-4" />}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <ToggleGroup
          type="single"
          value={metric}
          onValueChange={(v) => v && setMetric(v as ChaosMetric)}
          variant="outline"
        >
          {CHAOS.map(({ id, label, icon: Icon }) => (
            <ToggleGroupItem key={id} value={id} aria-label={label}>
              <Icon className="h-4 w-4" />
              <span className="hidden sm:inline">{label}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <p className="text-sm text-muted-foreground">{active.blurb}</p>
      </div>

      {chaos.error ? (
        <QueryError message={chaos.error} />
      ) : chaos.loading ? (
        <ChartSkeleton height={360} />
      ) : rows.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
          {rows.map((r, i) => (
            <Card key={`${r.pickup_zip}-${r.dropoff_zip}-${i}`} className={i === 0 ? 'border-warning/50 bg-warning/5' : undefined}>
              <CardContent className="p-5">
                <div className="flex items-start justify-between gap-2">
                  <Badge variant={i < 3 ? 'default' : 'secondary'} className="aog-mono">
                    #{i + 1}
                  </Badge>
                  <div className="text-right">
                    <div className="aog-mono text-[26px] leading-none font-bold tabular-nums text-foreground">
                      {primaryValue(r)}
                    </div>
                  </div>
                </div>
                <p className="mt-3 font-semibold text-foreground">{caption(metric, i)}</p>
                <div className="mt-2 flex items-center gap-1.5 text-sm text-muted-foreground">
                  <span className="font-medium text-foreground">{zoneName(r.pickup_zip)}</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                  <span className="font-medium text-foreground">{zoneName(r.dropoff_zip)}</span>
                </div>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground aog-mono tabular-nums">
                  <span>{minutes(r.minutes)}</span>
                  <span>{dec(r.trip_distance, 1)} mi</span>
                  <span>{usd(r.fare_amount, 2)}</span>
                  <span>{dec(r.speed_mph)} mph</span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <EmptyState title="No chaos in this scope" description="A suspiciously smooth operation. Try widening the mission filters." />
      )}

      <Alert>
        <Info className="h-4 w-4" />
        <AlertDescription>
          {int(rows.length)} outliers shown from the current filter scope. These are genuine records from{' '}
          <span className="aog-mono">samples.nyctaxi.trips</span>, dramatised with festive flavour — the numbers are real.
        </AlertDescription>
      </Alert>
    </div>
  );
}
