/**
 * Advent of Genie Apps collection header — identical across the collection.
 * Only the app title and day number change.
 */
export const APP_TITLE = 'Santa’s Mailroom — Christmas Wishes Through Time';
/** Day of the Advent of Genie collection this app belongs to. */
export const DAY_NUMBER = 21;

export function AdventHeader() {
  const day = String(DAY_NUMBER).padStart(2, '0');
  return (
    <header className="sticky top-0 z-50 h-16 border-t-[3px] border-advent-lava bg-advent-navy font-sans text-advent-white sm:h-[76px]">
      <div className="mx-auto flex h-full max-w-[1200px] items-center gap-2 px-4 sm:gap-4 sm:px-6 lg:px-8">
        <div className="flex shrink-0 items-center">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            role="img"
            aria-label="Databricks"
            className="h-[27px] w-[27px] fill-advent-lava sm:h-8 sm:w-8"
          >
            <title>Databricks</title>
            <path d="M.95 14.184L12 20.403l9.919-5.55v2.21L12 22.662l-10.484-5.96-.565.308v.77L12 24l11.05-6.218v-4.317l-.515-.309L12 19.118l-9.867-5.653v-2.21L12 16.805l11.05-6.218V6.32l-.515-.308L12 11.974 2.647 6.681 12 1.388l7.76 4.368.668-.411v-.566L12 0 .95 6.27v.72L12 13.207l9.919-5.55v2.26L12 15.52 1.516 9.56l-.565.308Z" />
          </svg>
          <span className="mx-2 h-6 w-px bg-advent-divider sm:mx-4" aria-hidden="true" />
          <span className="whitespace-nowrap text-xs font-extrabold uppercase tracking-[0.06em] sm:text-[15px]">
            Advent of Genie Apps
          </span>
        </div>
        <span className="hidden min-w-0 flex-1 truncate text-sm font-medium text-advent-title sm:block">
          <span aria-hidden="true" className="mr-2">
            ·
          </span>
          {APP_TITLE}
        </span>
        <span className="ml-auto flex min-h-9 shrink-0 items-center whitespace-nowrap rounded-full border border-advent-day-border bg-advent-day-bg px-2 font-mono text-[11px] font-bold text-advent-day-ink sm:px-3 sm:text-xs">
          DAY {day} / 24
        </span>
      </div>
    </header>
  );
}
