import { NavLink, Outlet, useLocation } from 'react-router';
import { BookOpen, Layers, LineChart, Settings } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

import { AppBar, useSession } from './AppBar';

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
  const session = useSession();
  const immersive = pathname.startsWith('/session') || pathname.startsWith('/modules/new');
  return (
    <div className="min-h-dvh bg-background">
      <AppBar><span className="hidden text-sm text-muted-foreground sm:inline">Learn. Remember. Repeat.</span>{session?.isAdmin && <button onClick={session.openAdmin} className="px-2 py-2 text-xs underline">Admin</button>}<button onClick={session?.signOut} className="px-2 py-2 text-xs underline">Sign out</button></AppBar>
      <main className={cn('mx-auto w-full max-w-[480px] px-4 sm:px-6', immersive ? 'pb-8' : 'pb-28')}>
        <Outlet />
      </main>
      {!immersive && <BottomNav />}
    </div>
  );
}
