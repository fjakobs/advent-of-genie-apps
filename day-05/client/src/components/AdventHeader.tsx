/**
 * Advent of Genie Apps — shared collection header.
 * Visually identical across all 24 apps; only the title and day number change.
 */
export function AdventHeader({ title, day }: { title: string; day: number }) {
  const dd = String(day).padStart(2, '0');
  return (
    <header className="advent-header">
      <div className="advent-header__inner">
        <div className="flex items-center flex-shrink-0">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            className="w-8 h-8 sm:w-8 sm:h-8"
            width={32}
            height={32}
            role="img"
            aria-label="Databricks"
            fill="#FF3621"
          >
            <title>Databricks</title>
            <path d="M.95 14.184L12 20.403l9.919-5.55v2.21L12 22.662l-10.484-5.96-.565.308v.77L12 24l11.05-6.218v-4.317l-.515-.309L12 19.118l-9.867-5.653v-2.21L12 16.805l11.05-6.218V6.32l-.515-.308L12 11.974 2.647 6.681 12 1.388l7.76 4.368.668-.411v-.566L12 0 .95 6.27v.72L12 13.207l9.919-5.55v2.26L12 15.52 1.516 9.56l-.565.308Z" />
          </svg>
          <div className="advent-header__divider" />
          <span className="advent-header__collection">ADVENT OF GENIE APPS</span>
        </div>
        <span className="advent-header__title">· {title}</span>
        <span className="advent-header__day tabular">DAY {dd} / 24</span>
      </div>
    </header>
  );
}
