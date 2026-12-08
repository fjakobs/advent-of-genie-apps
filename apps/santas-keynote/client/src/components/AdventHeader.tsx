import { DatabricksMark } from './DatabricksMark';

/**
 * The non-negotiable Advent of Genie Apps global header — visually identical in
 * every app in the collection. Only the app title and day number change.
 */
export function AdventHeader({ appTitle }: { appTitle: string }) {
  return (
    <header
      className="relative z-50 w-full shrink-0"
      style={{ height: 'var(--advent-header-h)', background: '#0B2026', borderTop: '3px solid #FF3621' }}
    >
      <div className="mx-auto flex h-full max-w-[1200px] items-center gap-4 px-4 sm:px-6 md:px-8">
        <div className="flex shrink-0 items-center">
          <DatabricksMark size={32} />
          <span
            aria-hidden
            className="mx-3 hidden h-6 w-px sm:block"
            style={{ background: 'rgba(255,255,255,.25)' }}
          />
          <span className="hidden whitespace-nowrap font-extrabold uppercase tracking-[0.06em] text-white sm:inline text-[12px] md:text-[15px]">
            Advent of Genie Apps
          </span>
        </div>

        <span className="hidden min-w-0 flex-1 truncate text-[14px] font-medium sm:block" style={{ color: '#D8E4E4' }}>
          <span aria-hidden className="mr-2 opacity-50">
            ·
          </span>
          {appTitle}
        </span>

        <div className="ml-auto flex items-center sm:ml-0">
          <span
            className="font-mono-dm whitespace-nowrap rounded-full font-bold"
            style={{
              border: '1px solid rgba(232,184,90,.65)',
              background: 'rgba(232,184,90,.12)',
              color: '#FFE3A2',
              fontSize: '12px',
              padding: '8px 12px',
            }}
          >
            DAY 09 / 24
          </span>
        </div>
      </div>
    </header>
  );
}
