import { createBrowserRouter, NavLink, Outlet, RouterProvider, useRouteError, isRouteErrorResponse, Link } from 'react-router';
import { Button } from '@databricks/appkit-ui/react';
import { AdventHeader } from './components/AdventHeader';
import { LodgeBackdrop } from './components/LodgeBackdrop';
import { SoundToggle } from './components/SoundToggle';
import { LobbyPage } from './pages/LobbyPage';
import { TablePage } from './pages/TablePage';
import { MemoryPage } from './pages/MemoryPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { useLastEvaluation } from './lib/lastEvaluation';

function tabClass({ isActive }: { isActive: boolean }) {
  return `px-4 py-2 rounded-md text-sm font-semibold transition-colors ${
    isActive ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground'
  }`;
}

function Layout() {
  const lastEval = useLastEvaluation();
  const q = lastEval ? `?eval=${lastEval}` : '';
  return (
    <div className="min-h-screen lodge-bg flex flex-col relative isolate">
      <LodgeBackdrop />
      <AdventHeader />
      <div className="relative z-[1] w-full max-w-[1400px] mx-auto px-4 md:px-8 pt-4 flex flex-wrap items-center gap-2">
        <nav aria-label="Views" className="flex flex-wrap gap-1">
          <NavLink to="/" end className={tabClass}>
            Lobby
          </NavLink>
          {lastEval && (
            <NavLink to={`/eval/${lastEval}`} className={tabClass}>
              Poker table
            </NavLink>
          )}
          <NavLink to={`/memory${q}`} className={tabClass}>
            Memory observatory
          </NavLink>
        </nav>
        <div className="ml-auto">
          <SoundToggle />
        </div>
      </div>
      <main className="relative z-[1] flex-1 w-full max-w-[1400px] mx-auto px-4 md:px-8 py-6">
        <Outlet />
      </main>
      <footer className="relative z-[1] text-center text-xs text-muted-foreground py-6">
        Advent of Genie Apps · Built with Databricks · Virtual chips only, no real money
      </footer>
    </div>
  );
}

function RouteErrorPage() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : 'Something went wrong.';
  return (
    <div className="min-h-screen lodge-bg">
      <AdventHeader />
      <div className="max-w-xl mx-auto mt-16 glass rounded-2xl p-8 text-center space-y-4">
        <h1 className="text-2xl font-bold">The cards slipped off the table</h1>
        <p className="text-muted-foreground">{message}</p>
        <Button asChild>
          <Link to="/">Back to the lobby</Link>
        </Button>
      </div>
    </div>
  );
}

function NotFound() {
  return (
    <div className="max-w-xl mx-auto mt-16 glass rounded-2xl p-8 text-center space-y-4">
      <h1 className="text-2xl font-bold">No table here</h1>
      <p className="text-muted-foreground">That address doesn’t exist.</p>
      <Button asChild>
        <Link to="/">Back to the lobby</Link>
      </Button>
    </div>
  );
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    errorElement: <RouteErrorPage />,
    children: [
      { path: '/', element: <LobbyPage /> },
      { path: '/eval/:evalId', element: <TablePage /> },
      { path: '/memory', element: <MemoryPage /> },
      { path: '/analytics', element: <AnalyticsPage /> },
      { path: '*', element: <NotFound /> },
    ],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
