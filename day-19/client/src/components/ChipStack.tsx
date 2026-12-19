/** Casino chip denominations, largest first, with their CSS colour class. */
const DENOMS = [
  { value: 100, cls: 'chip-black' },
  { value: 25, cls: 'chip-green' },
  { value: 5, cls: 'chip-red' },
  { value: 1, cls: 'chip-white' },
] as const;

const MAX_PER_COLUMN = 10;
const STEP = 3.5; // px between chips in a column

/** Breaks an amount into columns of chips, one column per denomination. */
function columns(amount: number) {
  let left = Math.max(0, Math.floor(amount));
  const cols: { cls: string; count: number }[] = [];
  for (const d of DENOMS) {
    const n = Math.floor(left / d.value);
    left -= n * d.value;
    if (n > 0) cols.push({ cls: d.cls, count: Math.min(n, MAX_PER_COLUMN) });
  }
  return cols.slice(0, 4);
}

/** Decorative chip stacks for an amount. The amount itself is always shown as text next to it. */
export function ChipStack({ amount, size = 22, className = '' }: { amount: number; size?: number; className?: string }) {
  const cols = columns(amount);
  if (!cols.length) return null;
  const chipH = size * 0.42;
  return (
    <div className={`flex items-end gap-[2px] ${className}`} aria-hidden>
      {cols.map((c, ci) => (
        <div key={c.cls} className="relative" style={{ width: size, height: chipH + (c.count - 1) * STEP + 3, marginBottom: ci % 2 ? 2 : 0 }}>
          {Array.from({ length: c.count }, (_, i) => (
            <span key={i} className={`chip ${c.cls}`} style={{ bottom: i * STEP, height: chipH }} />
          ))}
        </div>
      ))}
    </div>
  );
}
