import { Check } from 'lucide-react';

const PHASES = [
  { key: 'alert', label: 'Recall alert' },
  { key: 'investigated', label: 'Impact traced' },
  { key: 'planned', label: 'Plan proposed' },
  { key: 'approved', label: 'Santa approved' },
  { key: 'contained', label: 'Contained' },
] as const;

export function PhaseTrack({ current }: { current: number }) {
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-3" aria-label="Incident progress">
      {PHASES.map((p, i) => {
        const done = i < current || (i === current && i === PHASES.length - 1);
        const active = i === current && !done;
        return (
          <li key={p.key} className="flex items-center gap-2">
            <span
              aria-current={active ? 'step' : undefined}
              className={`flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold transition-colors duration-300 ${
                done
                  ? 'bg-evergreen-soft text-evergreen-dark'
                  : active
                    ? i === 0
                      ? 'pulse-lava bg-primary text-primary-foreground'
                      : 'bg-navy text-primary-foreground'
                    : 'bg-oat-medium text-muted-foreground'
              }`}
            >
              {done && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
              {p.label}
            </span>
            {i < PHASES.length - 1 && (
              <span
                aria-hidden="true"
                className={`h-px w-4 sm:w-6 ${i < current ? 'bg-evergreen' : 'bg-border-strong'}`}
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}
