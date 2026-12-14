export const APP_TITLE = 'Elf Winter Travel Agency';

/** Shared Advent of Genie Apps collection header. Only the app title and day vary. */
export function AdventHeader({ day }: { day: number | null }) {
  const dayLabel = day ? `DAY ${String(day).padStart(2, '0')} / 24` : 'DAY — / 24';
  return (
    <header className="advent-header no-print" role="banner">
      <div className="advent-header__inner">
        <div className="advent-header__left">
          <svg
            className="advent-header__mark"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            width="32"
            height="32"
            role="img"
            aria-label="Databricks"
            fill="currentColor"
          >
            <title>Databricks</title>
            <path d="M.95 14.184L12 20.403l9.919-5.55v2.21L12 22.662l-10.484-5.96-.565.308v.77L12 24l11.05-6.218v-4.317l-.515-.309L12 19.118l-9.867-5.653v-2.21L12 16.805l11.05-6.218V6.32l-.515-.308L12 11.974 2.647 6.681 12 1.388l7.76 4.368.668-.411v-.566L12 0 .95 6.27v.72L12 13.207l9.919-5.55v2.26L12 15.52 1.516 9.56l-.565.308Z" />
          </svg>
          <span className="advent-header__divider" aria-hidden="true" />
          <span className="advent-header__collection">Advent of Genie Apps</span>
          <span className="advent-header__dot" aria-hidden="true">·</span>
          <span className="advent-header__app">{APP_TITLE}</span>
        </div>
        <span className="advent-header__day" aria-label={day ? `Day ${day} of 24` : 'Day not set'}>
          {dayLabel}
        </span>
      </div>
    </header>
  );
}
