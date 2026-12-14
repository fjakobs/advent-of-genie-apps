import { useEffect, useState } from 'react';
import { BrowserRouter, Link, NavLink, Outlet, Route, Routes, useLocation } from 'react-router';
import { AdventHeader, APP_TITLE } from './components/AdventHeader';
import { api } from './lib/api';
import { SavedProvider, useSaved } from './lib/saved';
import { SearchProvider } from './lib/search';
import { HolidayPage } from './pages/HolidayPage';
import { HomePage } from './pages/HomePage';
import { ResultsPage } from './pages/ResultsPage';
import { StayPage } from './pages/StayPage';
import { TripsPage } from './pages/TripsPage';
import { VoucherPage } from './pages/VoucherPage';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [pathname]);
  return null;
}

function SiteNav() {
  const { saved } = useSaved();
  const link = ({ isActive }: { isActive: boolean }) =>
    `rounded-md px-2 py-1 text-sm transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring ${isActive ? 'text-foreground' : 'text-muted-foreground'}`;
  return (
    <nav aria-label="Agency" className="no-print border-b border-border/70 bg-background">
      <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-8">
        <Link to="/" className="text-[15px] font-semibold tracking-tight text-foreground focus-visible:outline-2 focus-visible:outline-ring">
          {APP_TITLE}
        </Link>
        <div className="flex flex-wrap items-center gap-1 sm:gap-3">
          <NavLink to="/" end className={link}>Plan an escape</NavLink>
          <NavLink to="/search" className={link}>Your shortlist</NavLink>
          <NavLink to="/trips" className={link}>
            My holidays{saved.length > 0 ? ` (${saved.length})` : ''}
          </NavLink>
        </div>
      </div>
    </nav>
  );
}

function Layout({ day }: { day: number | null }) {
  return (
    <div className="flex min-h-screen flex-col">
      <AdventHeader day={day} />
      <SiteNav />
      <main className="flex-1">
        <Outlet />
      </main>
      <footer className="no-print border-t border-border/70">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-2 px-4 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <span>Advent of Genie Apps · Built with Databricks</span>
          <span>Photography is illustrative. Reservations are simulated; nothing is booked or charged.</span>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  const [day, setDay] = useState<number | null>(null);
  useEffect(() => {
    api.config().then((c) => setDay(c.day)).catch(() => setDay(null));
  }, []);
  return (
    <BrowserRouter>
      <ScrollToTop />
      <SavedProvider>
        <SearchProvider>
          <Routes>
            <Route element={<Layout day={day} />}>
              <Route index element={<HomePage />} />
              <Route path="search" element={<ResultsPage />} />
              <Route path="stay/:id" element={<StayPage />} />
              <Route path="holiday/:id" element={<HolidayPage />} />
              <Route path="voucher/:ref" element={<VoucherPage />} />
              <Route path="trips" element={<TripsPage />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
        </SearchProvider>
      </SavedProvider>
    </BrowserRouter>
  );
}

function NotFound() {
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-24 sm:px-8">
      <h1 className="display text-4xl">This page has gone off-piste</h1>
      <p className="mt-4 text-muted-foreground">
        <Link className="underline underline-offset-4" to="/">Return to the agency</Link>
      </p>
    </div>
  );
}
