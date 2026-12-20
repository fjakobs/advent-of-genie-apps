import { CATEGORIES, CATEGORY_LABEL, type Category, type Item } from '../lib/api';
import { cn } from '../lib/utils';

/** Shop-style department tabs with item counts. */
export function CategoryChips({
  value,
  onChange,
  items,
  compact,
}: {
  value: Category | 'all';
  onChange: (v: Category | 'all') => void;
  items: Item[];
  compact?: boolean;
}) {
  const counts = new Map<string, number>();
  for (const i of items) counts.set(i.category, (counts.get(i.category) ?? 0) + 1);
  const options: (Category | 'all')[] = ['all', ...CATEGORIES];
  return (
    <div
      role="group"
      aria-label="Filter by category"
      className={cn('no-scrollbar flex overflow-x-auto border-b border-border', compact ? 'gap-3' : 'gap-6')}
    >
      {options.map((c) => {
        const active = value === c;
        const n = c === 'all' ? items.length : (counts.get(c) ?? 0);
        return (
          <button
            key={c}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(c)}
            className={cn(
              'relative shrink-0 whitespace-nowrap transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
              compact ? 'h-9 text-xs' : 'h-11 text-sm',
              active
                ? 'font-bold text-foreground after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-foreground'
                : 'font-medium text-muted-foreground hover:text-foreground',
            )}
          >
            {c === 'all' ? 'All' : CATEGORY_LABEL[c]}
            <sup className="ml-0.5 font-mono text-[10px]">{n}</sup>
          </button>
        );
      })}
    </div>
  );
}
