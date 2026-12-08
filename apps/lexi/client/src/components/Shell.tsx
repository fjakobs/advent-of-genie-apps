import { NavLink, Outlet, useLocation } from 'react-router';
import { BookOpen, Layers, LineChart, Settings } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export const APP_TITLE = 'Lexi — Learn. Remember. Repeat.';
const DAY = 15;

function DatabricksMark({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" role="img" aria-label="Databricks" className={cn('text-lava', className)} fill="currentColor">
      <title>Databricks</title>
      <path d="M.95 14.184L12 20.403l9.919-5.55v2.21L12 22.662l-10.484-5.96-.565.308v.77L12 24l11.05-6.218v-4.317l-.515-.309L12 19.118l-9.867-5.653v-2.21L12 16.805l11.05-6.218V6.32l-.515-.308L12 11.974 2.647 6.681 12 1.388l7.76 4.368.668-.411v-.566L12 0 .95 6.27v.72L12 13.207l9.919-5.55v2.26L12 15.52 1.516 9.56l-.565.308Z" />
    </svg>
  );
}

/** The shared Advent of Genie collection header. */
export function CollectionHeader() {
  return (
    <header className="sticky top-0 z-50 h-16 w-full border-t-[3px] border-lava bg-navy text-on-dark sm:h-[76px]">
      <div className="mx-auto flex h-full max-w-[1200px] items-center gap-2 px-4 sm:gap-4 sm:px-6 lg:px-8">
        <div className="flex shrink-0 items-center">
          <DatabricksMark className="h-[27px] w-[27px] sm:h-8 sm:w-8" />
          <span aria-hidden className="mx-2 h-6 w-px bg-on-dark/25 sm:mx-4" />
          <span className="whitespace-nowrap text-[12px] font-extrabold uppercase tracking-[0.06em] sm:text-[15px]">Advent of Genie Apps</span>
        </div>
        <span className="hidden min-w-0 flex-1 truncate text-sm font-medium text-header-subtle sm:block">
          <span aria-hidden className="mr-2">·</span>
          {APP_TITLE}
        </span>
        <span className="flex-1 sm:hidden" />
        <span className="inline-flex min-h-9 items-center whitespace-nowrap rounded-full border border-gold/65 bg-gold/12 px-2 font-mono text-[11px] font-bold text-gold-ink sm:px-3 sm:text-xs">
          DAY {String(DAY).padStart(2, '0')} / 24
        </span>
      </div>
    </header>
  );
}

function BottomNav() {
  const { t } = useI18n();
  const items = [
    { to: '/', label: t('navLearn'), icon: BookOpen, end: true },
    { to: '/modules', label: t('navModules'), icon: Layers, end: false },
    { to: '/progress', label: t('navProgress'), icon: LineChart, end: false },
    { to: '/settings', label: t('navSettings'), icon: Settings, end: false },
  ];
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      <ul className="mx-auto grid max-w-[480px] grid-cols-4">
        {items.map(({ to, label, icon: Icon, end }) => (
          <li key={to}>
            <NavLink
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  'flex h-16 flex-col items-center justify-center gap-1 text-[12px] font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ring',
                  isActive ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <Icon className="h-6 w-6" strokeWidth={isActive ? 2.4 : 1.8} aria-hidden />
                  <span>{label}</span>
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function Shell() {
  const { pathname } = useLocation();
  const immersive = pathname.startsWith('/session') || pathname.startsWith('/modules/new');
  return (
    <div className="min-h-dvh bg-background">
      <CollectionHeader />
      <main className={cn('mx-auto w-full max-w-[480px] px-4 sm:px-6', immersive ? 'pb-8' : 'pb-28')}>
        <Outlet />
      </main>
      {!immersive && <BottomNav />}
    </div>
  );
}
