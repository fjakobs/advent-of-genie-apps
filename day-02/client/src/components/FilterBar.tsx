import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Button,
  Badge,
} from '@databricks/appkit-ui/react';
import { MapPin, Clock, RotateCcw } from 'lucide-react';
import { BOROUGH_OPTIONS, TIME_BANDS, useFilters, type BoroughOption } from '../lib/filters';

/**
 * Shared control bar. Every data screen (Overview, Map, Leaderboard,
 * Analytics, Chaos) reads these filters, so changing a value re-queries and
 * cross-connects all charts, KPIs, maps and tables at once.
 */
export function FilterBar() {
  const { borough, setBorough, band, setBandId, reset, isDefault } = useFilters();

  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="hidden sm:inline text-[12px] font-bold uppercase tracking-[0.08em] text-muted-foreground">
        Mission filters
      </span>

      <div className="flex items-center gap-2">
        <MapPin className="h-4 w-4 text-secondary" aria-hidden />
        <Select value={borough} onValueChange={(v) => setBorough(v as BoroughOption)}>
          <SelectTrigger className="h-10 w-[168px]" aria-label="Departure territory">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {BOROUGH_OPTIONS.map((b) => (
              <SelectItem key={b} value={b}>
                {b === 'All' ? 'All territories' : b}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex items-center gap-2">
        <Clock className="h-4 w-4 text-secondary" aria-hidden />
        <Select value={band.id} onValueChange={setBandId}>
          <SelectTrigger className="h-10 w-[228px]" aria-label="Operation shift">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TIME_BANDS.map((b) => (
              <SelectItem key={b.id} value={b.id}>
                {b.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {!isDefault ? (
        <Button variant="ghost" size="sm" onClick={reset} className="h-10">
          <RotateCcw className="h-4 w-4" />
          Reset
        </Button>
      ) : (
        <Badge variant="secondary" className="hidden md:inline-flex">
          Full operation
        </Badge>
      )}
    </div>
  );
}
