import type { SimSnapshot } from '../../../shared/sim-types';
import { simStore } from '../sim/store';
import { countdown, duration, num, pct } from './format';

const APP_TITLE = 'North Pole Digital Twin';
// Christmas Eve, the night this simulation takes place.
const DAY_NUMBER = 24;

function DatabricksMark() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="32" height="32" role="img" aria-label="Databricks" fill="var(--lava)" className="size-[27px] shrink-0 sm:size-8">
      <title>Databricks</title>
      <path d="M.95 14.184L12 20.403l9.919-5.55v2.21L12 22.662l-10.484-5.96-.565.308v.77L12 24l11.05-6.218v-4.317l-.515-.309L12 19.118l-9.867-5.653v-2.21L12 16.805l11.05-6.218V6.32l-.515-.308L12 11.974 2.647 6.681 12 1.388l7.76 4.368.668-.411v-.566L12 0 .95 6.27v.72L12 13.207l9.919-5.55v2.26L12 15.52 1.516 9.56l-.565.308Z" />
    </svg>
  );
}

function Kpi({ label, value, tone }: { label: string; value: string; tone?: 'ok' | 'warn' | 'bad' }) {
  const color = tone === 'bad' ? 'text-destructive' : tone === 'warn' ? 'text-warning' : tone === 'ok' ? 'text-success' : 'text-oat';
  return (
    <div className="flex min-w-0 flex-col leading-tight">
      <span className="text-xs whitespace-nowrap text-header-muted">{label}</span>
      <span className={`font-mono text-sm font-medium whitespace-nowrap tabular ${color}`}>{value}</span>
    </div>
  );
}

export function HeaderKpis({ snap }: { snap: SimSnapshot | null }) {
  if (!snap) return null;
  const remaining = snap.deadlineMinute - simStore.simNow();
  const delay = snap.projectedDelay;
  const avail = snap.energy.availability;
  const departed = snap.phase === 'departed';
  const late = departed ? Math.max(0, (snap.launchMinute ?? 0) - snap.deadlineMinute) : null;
  return (
    <div className="hidden items-center gap-5 lg:flex" aria-live="off">
      <Kpi label="Gifts loaded" value={`${num(snap.loaded)} / ${num(snap.requiredGifts)}`} tone={snap.loaded >= snap.requiredGifts ? 'ok' : undefined} />
      <Kpi label="Departure in" value={departed ? 'Departed' : remaining > 0 ? countdown(remaining) : 'Overdue'} tone={remaining <= 0 && !departed ? 'bad' : undefined} />
      <Kpi label="Energy" value={pct(avail)} tone={avail < 0.7 ? 'bad' : avail < 0.97 ? 'warn' : 'ok'} />
      <Kpi
        label="Projected delay"
        value={departed ? (late ? `${Math.round(late)} min late` : 'On time') : delay === null ? '—' : delay < 0.5 ? 'On time' : `${duration(delay)} late`}
        tone={departed ? (late ? 'bad' : 'ok') : delay !== null && delay >= 0.5 ? (delay > 30 ? 'bad' : 'warn') : 'ok'}
      />
    </div>
  );
}

export function Header({ snap }: { snap: SimSnapshot | null }) {
  return (
    <header className="relative z-50 h-16 shrink-0 border-t-[3px] border-lava bg-navy text-oat sm:h-[76px]">
      <div className="mx-auto flex h-full max-w-[1200px] items-center gap-2 px-4 sm:gap-4 sm:px-6 lg:px-8">
        <div className="flex shrink-0 items-center">
          <DatabricksMark />
          <span className="mx-2 h-6 w-px bg-oat/25 sm:mx-4" aria-hidden />
          <span className="text-xs font-extrabold tracking-[.06em] whitespace-nowrap uppercase sm:text-[15px]">Advent of Genie Apps</span>
        </div>
        <h1 className="hidden min-w-0 flex-1 truncate text-sm font-medium text-header-muted sm:block">
          <span aria-hidden className="mr-2">·</span>
          {APP_TITLE}
        </h1>
        <div className="flex-1 sm:hidden" />
        <HeaderKpis snap={snap} />
        <span className="inline-flex h-9 shrink-0 items-center rounded-full border border-gold/65 bg-gold/12 px-2 font-mono text-[11px] font-bold whitespace-nowrap text-gold-text sm:px-3 sm:text-xs">
          DAY {String(DAY_NUMBER).padStart(2, '0')} / 24
        </span>
      </div>
    </header>
  );
}
