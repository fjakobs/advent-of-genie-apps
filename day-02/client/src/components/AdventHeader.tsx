// Global Advent of Genie Apps collection header — section 4 of the shared
// design system. Visually identical across all 24 apps; only APP_TITLE and the
// day number change. The brandmark SVG (section 4A) is rendered intact.

const APP_TITLE = "Santa's Delivery Command";
const DAY_LABEL = 'DAY 02 / 24';

function DatabricksMark() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      className="h-8 w-8 sm:h-8 sm:w-8"
      width="32"
      height="32"
      role="img"
      aria-label="Databricks"
      fill="#FF3621"
    >
      <title>Databricks</title>
      <path d="M.95 14.184L12 20.403l9.919-5.55v2.21L12 22.662l-10.484-5.96-.565.308v.77L12 24l11.05-6.218v-4.317l-.515-.309L12 19.118l-9.867-5.653v-2.21L12 16.805l11.05-6.218V6.32l-.515-.308L12 11.974 2.647 6.681 12 1.388l7.76 4.368.668-.411v-.566L12 0 .95 6.27v.72L12 13.207l9.919-5.55v2.26L12 15.52 1.516 9.56l-.565.308Z" />
    </svg>
  );
}

export function AdventHeader() {
  return (
    <header className="aog-header">
      <div className="aog-header__inner">
        <div className="flex items-center" style={{ flexShrink: 0 }}>
          <DatabricksMark />
          <span className="aog-header__divider" />
          <span className="aog-header__collection">ADVENT OF GENIE APPS</span>
        </div>
        <span className="aog-header__app-title">· {APP_TITLE}</span>
        <span className="aog-header__day aog-mono">{DAY_LABEL}</span>
      </div>
    </header>
  );
}
