import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { sql } from '@databricks/appkit-ui/js';

export const BOROUGH_OPTIONS = ['All', 'Manhattan', 'Brooklyn', 'Queens', 'Bronx'] as const;
export type BoroughOption = (typeof BOROUGH_OPTIONS)[number];

export interface TimeBand {
  id: string;
  label: string;
  start: number;
  end: number;
}

// The historical taxi data is presented as one simulated Christmas Eve
// operation. Time-of-day bands are framed as shifts of the night mission.
export const TIME_BANDS: TimeBand[] = [
  { id: 'all', label: 'Whole operation (24h)', start: 0, end: 23 },
  { id: 'dawn', label: 'Early shift · 00:00–05:59', start: 0, end: 5 },
  { id: 'morning', label: 'Morning rush · 06:00–11:59', start: 6, end: 11 },
  { id: 'afternoon', label: 'Afternoon run · 12:00–17:59', start: 12, end: 17 },
  { id: 'evening', label: 'Evening sleigh · 18:00–23:59', start: 18, end: 23 },
];

interface FilterState {
  borough: BoroughOption;
  setBorough: (b: BoroughOption) => void;
  band: TimeBand;
  setBandId: (id: string) => void;
  reset: () => void;
  isDefault: boolean;
  /** SQL params shared by filter-aware queries. */
  params: {
    borough: ReturnType<typeof sql.string>;
    hour_start: ReturnType<typeof sql.number>;
    hour_end: ReturnType<typeof sql.number>;
  };
  /** SQL params for borough-agnostic queries (hour only). */
  hourParams: {
    hour_start: ReturnType<typeof sql.number>;
    hour_end: ReturnType<typeof sql.number>;
  };
}

const FilterContext = createContext<FilterState | null>(null);

export function FilterProvider({ children }: { children: ReactNode }) {
  const [borough, setBorough] = useState<BoroughOption>('All');
  const [bandId, setBandId] = useState<string>('all');

  const band = useMemo(() => TIME_BANDS.find((b) => b.id === bandId) ?? TIME_BANDS[0], [bandId]);

  const value = useMemo<FilterState>(() => {
    return {
      borough,
      setBorough,
      band,
      setBandId,
      reset: () => {
        setBorough('All');
        setBandId('all');
      },
      isDefault: borough === 'All' && bandId === 'all',
      params: {
        borough: sql.string(borough),
        hour_start: sql.number(band.start),
        hour_end: sql.number(band.end),
      },
      hourParams: {
        hour_start: sql.number(band.start),
        hour_end: sql.number(band.end),
      },
    };
  }, [borough, bandId, band]);

  return <FilterContext.Provider value={value}>{children}</FilterContext.Provider>;
}

export function useFilters(): FilterState {
  const ctx = useContext(FilterContext);
  if (!ctx) throw new Error('useFilters must be used within a FilterProvider');
  return ctx;
}
