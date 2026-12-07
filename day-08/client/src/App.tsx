import { createBrowserRouter, isRouteErrorResponse, Link, NavLink, Outlet, RouterProvider, useRouteError } from 'react-router';
import { Button, Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@databricks/appkit-ui/react';
import { CircleUserRound, Heart, ScanFace, Scissors, Shirt, Sparkles, TriangleAlert, WandSparkles } from 'lucide-react';
import { AdventHeader } from './components/AdventHeader';
import { DataProvider } from './lib/DataProvider';
import { cn } from './lib/utils';
import { FittingRoomPage } from './pages/FittingRoomPage';
import { WardrobePage } from './pages/WardrobePage';
import { HairPage } from './pages/HairPage';
import { StylistPage } from './pages/StylistPage';
import { DiscoverPage } from './pages/DiscoverPage';
import { LookbookPage } from './pages/LookbookPage';
import { ProfilePage } from './pages/ProfilePage';

const APP_TITLE = 'Christmas Party Fitting Room';

const TABS = [
  { to: '/wardrobe', label: 'Wardrobe', icon: Shirt },
  { to: '/hair', label: 'Hair', icon: Scissors },
  { to: '/', label: 'Fitting room', icon: ScanFace, end: true },
  { to: '/stylist', label: 'Stylist', icon: WandSparkles },
  { to: '/discover', label: 'Discover', icon: Sparkles },
  { to: '/lookbook', label: 'Favorites', icon: Heart },
];

function Layout() {
  return (
    <div className="pb-tabbar flex min-h-screen flex-col bg-background text-foreground">
      <AdventHeader appTitle={APP_TITLE} day={8} />
      <div className="subbar sticky z-40 border-b border-border bg-background/90 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link to="/" className="min-w-0 truncate text-[22px] font-extrabold tracking-[-0.03em] italic">
            fitting room<span className="text-gold">.</span>
            <h1 className="sr-only">{APP_TITLE}</h1>
          </Link>
          <div className="flex items-center gap-1">
            <NavLink to="/lookbook" aria-label="Favorites" className="grid size-11 place-items-center rounded-full hover:bg-muted">
              <Heart className="size-5" />
            </NavLink>
            <NavLink to="/profile" aria-label="Profile and privacy" className="grid size-11 place-items-center rounded-full hover:bg-muted">
              <CircleUserRound className="size-5" />
            </NavLink>
          </div>
        </div>
      </div>
      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <Outlet />
      </main>
      <footer className="pb-6 text-center text-xs text-muted-foreground">
        Advent of Genie Apps · Built with Databricks · Your photos are private to you and can be deleted anytime.
      </footer>
      <nav aria-label="Sections" className="tabbar fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur">
        <div className="mx-auto grid h-[72px] max-w-[1200px] grid-cols-6 px-2 sm:px-6 lg:px-8">
          {TABS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  'flex flex-col items-center justify-center gap-1 text-[11px] transition-colors duration-150 sm:text-sm',
                  isActive ? 'font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground',
                )
              }
            >
              <Icon className="size-5" aria-hidden="true" />
              <span className="truncate">{label}</span>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}

function RouteErrorPage() {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <AdventHeader appTitle={APP_TITLE} day={8} />
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <TriangleAlert />
          </EmptyMedia>
          <EmptyTitle>{notFound ? 'Page not found' : 'Something went wrong'}</EmptyTitle>
          <EmptyDescription>{notFound ? 'There is no page at this address.' : 'Reload the page to try again.'}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="flex-row justify-center">
          <Button variant="outline" onClick={() => window.location.reload()}>
            Reload
          </Button>
          <Button asChild>
            <Link to="/">Back to the fitting room</Link>
          </Button>
        </EmptyContent>
      </Empty>
    </div>
  );
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    errorElement: <RouteErrorPage />,
    children: [
      { path: '/', element: <FittingRoomPage /> },
      { path: '/wardrobe', element: <WardrobePage /> },
      { path: '/hair', element: <HairPage /> },
      { path: '/stylist', element: <StylistPage /> },
      { path: '/discover', element: <DiscoverPage /> },
      { path: '/lookbook', element: <LookbookPage /> },
      { path: '/profile', element: <ProfilePage /> },
      { path: '*', element: <RouteErrorPage /> },
    ],
  },
]);

export default function App() {
  return (
    <DataProvider>
      <RouterProvider router={router} />
    </DataProvider>
  );
}
