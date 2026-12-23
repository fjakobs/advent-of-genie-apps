import { APP_TITLE, DAY_LABEL } from '@/config';

/** Shared Advent of Genie Apps header — identical in every app except title and day. */
export function AdventHeader() {
  return (
    <header className="no-print sticky top-0 z-50 h-16 border-t-[3px] border-lava bg-navy text-snow sm:h-[76px]">
      <div className="mx-auto flex h-full max-w-[1200px] items-center gap-2 px-4 sm:gap-4 sm:px-6 lg:px-8">
        <div className="flex shrink-0 items-center">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            role="img"
            aria-label="Databricks"
            className="size-[27px] fill-lava sm:size-8"
          >
            <title>Databricks</title>
            <path d="M.95 14.184L12 20.403l9.919-5.55v2.21L12 22.662l-10.484-5.96-.565.308v.77L12 24l11.05-6.218v-4.317l-.515-.309L12 19.118l-9.867-5.653v-2.21L12 16.805l11.05-6.218V6.32l-.515-.308L12 11.974 2.647 6.681 12 1.388l7.76 4.368.668-.411v-.566L12 0 .95 6.27v.72L12 13.207l9.919-5.55v2.26L12 15.52 1.516 9.56l-.565.308Z" />
          </svg>
          <span className="mx-2 h-6 w-px bg-snow/25 sm:mx-4" aria-hidden />
          <span className="whitespace-nowrap text-xs font-extrabold uppercase tracking-[.06em] sm:text-[15px]">
            Advent of Genie Apps
          </span>
        </div>
        <span className="hidden min-w-0 flex-1 truncate text-sm font-medium text-header-sub sm:block">
          <span aria-hidden className="mr-3 text-snow/40">
            ·
          </span>
          {APP_TITLE}
        </span>
        <span className="flex-1 sm:hidden" />
        <span className="inline-flex min-h-9 items-center whitespace-nowrap rounded-full border border-gold/65 bg-gold/12 p-2 font-mono text-[11px] font-bold text-day sm:px-3 sm:text-xs">
          {DAY_LABEL}
        </span>
      </div>
    </header>
  );
}
