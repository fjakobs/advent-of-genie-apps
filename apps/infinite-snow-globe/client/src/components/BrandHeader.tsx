import { WORLD_LABELS, type WorldId } from '../engine/types';

interface BrandHeaderProps {
  world: WorldId;
  hidden: boolean;
  /** Leaves room for the editor panel on the right. */
  inset: boolean;
}

export function BrandHeader({ world, hidden, inset }: BrandHeaderProps) {
  return (
    <header
      className={`auto-hide pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-4 p-5 transition-opacity duration-700 sm:p-7 ${inset ? 'sm:pr-[25rem]' : ''} ${hidden ? 'opacity-0' : 'opacity-100'}`}
    >
      <div className="drop-shadow-lg">
        <p className="text-xs font-medium tracking-wide text-primary">Advent of Genie Apps</p>
        <h1 className="font-serif text-2xl font-semibold leading-tight text-foreground sm:text-3xl">The Infinite Snow Globe</h1>
      </div>
      <p key={world} aria-live="polite" className="animate-in fade-in slide-in-from-top-1 rounded-full px-3 py-1 text-sm text-foreground drop-shadow-lg duration-700 glass-panel">
        {WORLD_LABELS[world]}
      </p>
    </header>
  );
}
