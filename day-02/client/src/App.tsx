import { createBrowserRouter, RouterProvider, NavLink, Outlet, useLocation } from 'react-router';
import { useState } from 'react';
import { Button, Sheet, SheetContent, SheetHeader, SheetTitle, useIsMobile } from '@databricks/appkit-ui/react';
import { Menu, Gauge, Map, Trophy, BarChart3, Snowflake, Sparkles } from 'lucide-react';
import { AdventHeader } from './components/AdventHeader';
import { FilterBar } from './components/FilterBar';
import { FilterProvider } from './lib/filters';
import { OverviewPage } from './pages/OverviewPage';
import { MapPage } from './pages/MapPage';
import { LeaderboardPage } from './pages/LeaderboardPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { ChaosPage } from './pages/ChaosPage';
import { AnalystPage } from './pages/AnalystPage';

const NAV = [
  { to: '/', label: 'Mission Overview', icon: Gauge, end: true },
  { to: '/map', label: 'Delivery Map', icon: Map },
  { to: '/leaderboard', label: 'Elf Leaderboard', icon: Trophy },
  { to: '/analytics', label: 'Delivery Analytics', icon: BarChart3 },
  { to: '/chaos', label: 'Christmas Chaos', icon: Snowflake },
  { to: '/ask', label: "Ask Santa's Analyst", icon: Sparkles },
];

function Hero() {
  return (
    <div className="aog-hero text-white">
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 py-10 md:py-12">
        <div className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.08em] text-[#FFE3A2] mb-3">
          <Snowflake className="h-4 w-4 aog-snow" aria-hidden />
          <span>Christmas Eve Mission Control</span>
        </div>
        <h1 className="text-[36px] leading-[44px] md:text-[48px] md:leading-[56px] font-bold tracking-[-0.03em] max-w-3xl">
          Santa&apos;s Delivery Command
        </h1>
        <p className="mt-3 max-w-2xl text-[#D8E4E4] text-base md:text-lg">
          Santa outsourced Christmas Eve to New York&apos;s finest. You are the Head Elf — monitor every gift run
          across the five boroughs, rank the delivery teams, and chase down the night&apos;s wildest deliveries.
        </p>
        <div className="mt-5 flex flex-wrap gap-2 text-[12px]">
          <span className="rounded-full border border-white/20 bg-white/5 px-3 py-1.5">
            Source: <span className="aog-mono">samples.nyctaxi.trips</span>
          </span>
          <span className="rounded-full border border-white/20 bg-white/5 px-3 py-1.5">
            One trip = one gift delivery
          </span>
          <span className="rounded-full border border-[#E8B85A]/40 bg-[#E8B85A]/10 px-3 py-1.5 text-[#FFE3A2]">
            Simulated from historical data — not live activity
          </span>
        </div>
      </div>
    </div>
  );
}

function SubNav() {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const showFilters = location.pathname !== '/ask';

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `inline-flex items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-sm font-semibold transition-colors ${
      isActive
        ? 'bg-secondary text-secondary-foreground'
        : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
    }`;

  return (
    <div className="sticky top-[76px] z-40 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3 py-3">
          {/* Full nav on large screens (all tabs fit the 1200px row) */}
          <nav className="hidden lg:flex items-center gap-1">
            {NAV.map(({ to, label, icon: Icon, end }) => (
              <NavLink key={to} to={to} end={end} className={linkClass}>
                <Icon className="h-4 w-4" aria-hidden />
                {label}
              </NavLink>
            ))}
          </nav>

          {/* Compact menu trigger below lg */}
          <div className="lg:hidden">
            <Sheet open={open && isMobile} onOpenChange={setOpen}>
              <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
                <Menu className="h-4 w-4" />
                Sections
              </Button>
              <SheetContent side="left">
                <SheetHeader>
                  <SheetTitle>Mission sections</SheetTitle>
                </SheetHeader>
                <nav className="mt-4 flex flex-col gap-1">
                  {NAV.map(({ to, label, icon: Icon, end }) => (
                    <NavLink key={to} to={to} end={end} className={linkClass} onClick={() => setOpen(false)}>
                      <Icon className="h-4 w-4" aria-hidden />
                      {label}
                    </NavLink>
                  ))}
                </nav>
              </SheetContent>
            </Sheet>
          </div>

          {/* Current section label beside the menu trigger (compact view only) */}
          <span className="lg:hidden text-sm font-semibold text-foreground truncate">
            {NAV.find((n) => (n.end ? location.pathname === n.to : location.pathname.startsWith(n.to)))?.label}
          </span>
        </div>

        {showFilters && (
          <div className="flex items-center gap-3 border-t border-border py-3">
            <FilterBar />
          </div>
        )}
      </div>
    </div>
  );
}

function Layout() {
  return (
    <FilterProvider>
      <div className="min-h-screen bg-background flex flex-col">
        <AdventHeader />
        <Hero />
        <SubNav />
        <main className="flex-1">
          <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 py-8 md:py-10">
            <Outlet />
          </div>
        </main>
        <footer className="border-t border-border bg-card">
          <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 py-6 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
            <span>Advent of Genie Apps · Built with Databricks</span>
            <span className="aog-mono text-xs">Day 02 of 24 · NYC Taxi sample data</span>
          </div>
        </footer>
      </div>
    </FilterProvider>
  );
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <OverviewPage /> },
      { path: '/map', element: <MapPage /> },
      { path: '/leaderboard', element: <LeaderboardPage /> },
      { path: '/analytics', element: <AnalyticsPage /> },
      { path: '/chaos', element: <ChaosPage /> },
      { path: '/ask', element: <AnalystPage /> },
    ],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
