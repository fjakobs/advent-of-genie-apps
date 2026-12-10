// Advent of Genie Apps — shared global collection header. Visually identical
// across every app; only the title and day number change.
export function Header() {
  return (
    <header className="aog-header">
      <div className="aog-header-topline" />
      <div className="aog-header-inner">
        <div className="aog-header-left">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            className="aog-brandmark"
            role="img"
            aria-label="Databricks"
            fill="#FF3621"
          >
            <title>Databricks</title>
            <path d="M.95 14.184L12 20.403l9.919-5.55v2.21L12 22.662l-10.484-5.96-.565.308v.77L12 24l11.05-6.218v-4.317l-.515-.309L12 19.118l-9.867-5.653v-2.21L12 16.805l11.05-6.218V6.32l-.515-.308L12 11.974 2.647 6.681 12 1.388l7.76 4.368.668-.411v-.566L12 0 .95 6.27v.72L12 13.207l9.919-5.55v2.26L12 15.52 1.516 9.56l-.565.308Z" />
          </svg>
          <span className="aog-divider" />
          <span className="aog-collection">ADVENT OF GENIE APPS</span>
          <span className="aog-middot">·</span>
          <span className="aog-apptitle">Alpine Showdown — Human vs. AI</span>
        </div>
        <div className="aog-day">DAY 10 / 24</div>
      </div>
    </header>
  );
}
