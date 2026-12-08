/** The shared Advent of Genie Apps collection header — pixel-identical across
 *  all 24 apps. Only the app title and day number change. */
export function AdventHeader({ day = 11, total = 24 }: { day?: number; total?: number }) {
  const dd = String(day).padStart(2, '0');
  const tt = String(total).padStart(2, '0');
  return (
    <header
      className="relative w-full"
      style={{ height: 76, background: '#0B2026', zIndex: 50 }}
    >
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 3, background: '#FF3621' }} />
      <div
        className="mx-auto flex h-full items-center"
        style={{ maxWidth: 1200, gap: 16, paddingLeft: 'var(--hpad)', paddingRight: 'var(--hpad)' }}
      >
        <div className="flex flex-shrink-0 items-center">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            className="advent-logo"
            role="img"
            aria-label="Databricks"
            fill="#FF3621"
          >
            <title>Databricks</title>
            <path d="M.95 14.184L12 20.403l9.919-5.55v2.21L12 22.662l-10.484-5.96-.565.308v.77L12 24l11.05-6.218v-4.317l-.515-.309L12 19.118l-9.867-5.653v-2.21L12 16.805l11.05-6.218V6.32l-.515-.308L12 11.974 2.647 6.681 12 1.388l7.76 4.368.668-.411v-.566L12 0 .95 6.27v.72L12 13.207l9.919-5.55v2.26L12 15.52 1.516 9.56l-.565.308Z" />
          </svg>
          <span
            className="advent-divider"
            style={{ width: 1, height: 24, margin: '0 16px', background: 'rgba(255,255,255,.25)' }}
          />
          <span className="advent-collection" style={{ color: '#fff', fontWeight: 800, letterSpacing: '.06em', whiteSpace: 'nowrap' }}>
            ADVENT OF GENIE APPS
          </span>
        </div>

        <span
          className="advent-app-title min-w-0 flex-1 truncate"
          style={{ fontSize: 14, fontWeight: 500, color: '#D8E4E4' }}
        >
          · The Holiday Discount Disaster
        </span>

        <span
          className="flex-shrink-0"
          style={{
            borderRadius: 999,
            border: '1px solid rgba(232,184,90,.65)',
            background: 'rgba(232,184,90,.12)',
            color: '#FFE3A2',
            fontFamily: 'var(--font-mono)',
            fontWeight: 700,
            fontSize: 12,
            padding: '8px 12px',
            whiteSpace: 'nowrap',
          }}
        >
          DAY {dd} / {tt}
        </span>
      </div>

      <style>{`
        :root { --hpad: 32px; }
        .advent-logo { width: 32px; height: 32px; }
        @media (max-width: 1023px) { :root { --hpad: 24px; } }
        @media (max-width: 639px) {
          :root { --hpad: 16px; }
          header { height: 64px !important; }
          .advent-logo { width: 27px; height: 27px; }
          .advent-collection { font-size: 12px !important; }
          .advent-divider { margin: 0 8px !important; }
          .advent-app-title { display: none !important; }
        }
        @media (min-width: 640px) { .advent-collection { font-size: 15px; } }
      `}</style>
    </header>
  );
}
