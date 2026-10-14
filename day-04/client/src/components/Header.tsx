/**
 * The shared Advent of Genie Apps collection header — identical across all 24
 * apps. Only the app title and day number change. Navy background, 3px lava top
 * line, embedded Databricks brandmark (rendered intact, never recolored).
 */
export function Header() {
  return (
    <header
      className="sticky top-0 z-50 w-full"
      style={{ background: '#0B2026', borderTop: '3px solid #FF3621' }}
    >
      <div className="mx-auto flex h-16 max-w-[1200px] items-center gap-2 px-4 sm:h-[76px] sm:gap-4 sm:px-8">
        {/* Left cluster: brandmark + collection title */}
        <div className="flex flex-shrink-0 items-center">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            className="h-7 w-7 sm:h-8 sm:w-8"
            role="img"
            aria-label="Databricks"
            fill="#FF3621"
          >
            <title>Databricks</title>
            <path d="M.95 14.184L12 20.403l9.919-5.55v2.21L12 22.662l-10.484-5.96-.565.308v.77L12 24l11.05-6.218v-4.317l-.515-.309L12 19.118l-9.867-5.653v-2.21L12 16.805l11.05-6.218V6.32l-.515-.308L12 11.974 2.647 6.681 12 1.388l7.76 4.368.668-.411v-.566L12 0 .95 6.27v.72L12 13.207l9.919-5.55v2.26L12 15.52 1.516 9.56l-.565.308Z" />
          </svg>
          <div
            className="mx-2 h-6 w-px sm:mx-4"
            style={{ background: 'rgba(255,255,255,0.25)' }}
            aria-hidden
          />
          <span
            className="whitespace-nowrap text-[12px] font-extrabold uppercase tracking-[0.06em] text-white sm:text-[15px]"
            style={{ fontFamily: "'DM Sans', sans-serif" }}
          >
            Advent of Genie Apps
          </span>
        </div>

        {/* Center: current app title (hidden on mobile) */}
        <span
          className="hidden min-w-0 flex-1 truncate text-[14px] font-medium sm:block"
          style={{ color: '#D8E4E4' }}
        >
          · Who Stole Santa&apos;s Cookies?
        </span>

        {/* Right: day indicator pill */}
        <div className="ml-auto flex-shrink-0 sm:ml-0">
          <span
            className="font-mono whitespace-nowrap rounded-full px-2 py-2 text-[11px] font-bold sm:px-3 sm:text-[12px]"
            style={{
              border: '1px solid rgba(232,184,90,0.65)',
              background: 'rgba(232,184,90,0.12)',
              color: '#FFE3A2',
            }}
          >
            DAY 04 / 24
          </span>
        </div>
      </div>
    </header>
  );
}
