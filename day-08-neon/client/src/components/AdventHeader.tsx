import { Sparkles } from 'lucide-react';

export function AdventHeader({ appTitle, day }: { appTitle: string; day: number }) {
  const dayLabel = `DAY ${String(day).padStart(2, '0')} / 24`;
  return (
    <header className="advent-header">
      <div className="advent-header__inner">
        <div className="advent-header__identity">
          <Sparkles className="advent-header__logo" aria-hidden="true" />
          <span className="advent-header__divider" aria-hidden="true" />
          <span className="advent-header__collection">Advent of Genie Apps</span>
        </div>
        <span className="advent-header__app-title">· {appTitle}</span>
        <span className="advent-header__day" aria-label={`Day ${day} of 24`}>
          {dayLabel}
        </span>
      </div>
    </header>
  );
}
