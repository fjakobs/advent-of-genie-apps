import { createBrowserRouter, isRouteErrorResponse, Link, NavLink, Outlet, RouterProvider, useRouteError } from 'react-router';
import { Button, Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from '@databricks/appkit-ui/react';
import { AdventHeader } from './components/AdventHeader';
import { MailroomPage } from './pages/MailroomPage';
import { TimeMachinePage } from './pages/TimeMachinePage';
import { DearSantaPage } from './pages/DearSantaPage';
import { LetterPage } from './pages/LetterPage';

const navClass = ({ isActive }: { isActive: boolean }) =>
  `relative px-1 py-3 font-display text-lg tracking-wide transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
    isActive ? 'text-wood-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-brass' : 'text-wood-foreground/70 hover:text-wood-foreground'
  }`;

function Layout() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <AdventHeader />
      <div className="bg-wood text-wood-foreground">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-x-8 gap-y-1 px-4 sm:px-6 lg:px-8">
          <Link to="/" className="flex items-baseline gap-3 py-3 focus-visible:outline-2 focus-visible:outline-ring">
            <span className="font-display text-2xl">Santa’s Mailroom</span>
            <span className="hidden font-display text-sm italic text-wood-foreground/70 md:inline">Christmas wishes through time</span>
          </Link>
          <nav aria-label="Main" className="flex gap-6">
            <NavLink to="/" end className={navClass}>
              Mailroom
            </NavLink>
            <NavLink to="/time-machine" className={navClass}>
              Time Machine
            </NavLink>
            <NavLink to="/dear-santa" className={navClass}>
              Dear Santa
            </NavLink>
          </nav>
        </div>
      </div>
      <main className="archive-floor flex-1">
        <Outlet />
      </main>
      <footer className="bg-wood py-6 text-center text-sm text-wood-foreground/80">
        Advent of Genie Apps · Built with Databricks
      </footer>
    </div>
  );
}

function RouteErrorPage() {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  return (
    <Empty className="py-24">
      <EmptyHeader>
        <EmptyTitle>{notFound ? 'This letter went astray' : 'Something went wrong'}</EmptyTitle>
        <EmptyDescription>
          {notFound ? 'There is no page at this address.' : 'Reload the page, or return to the mailroom.'}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="flex-row justify-center">
        <Button variant="outline" onClick={() => window.location.reload()}>
          Reload
        </Button>
        <Button asChild>
          <Link to="/">Back to the mailroom</Link>
        </Button>
      </EmptyContent>
    </Empty>
  );
}

function NotFoundPage() {
  return (
    <Empty className="py-24">
      <EmptyHeader>
        <EmptyTitle>This letter went astray</EmptyTitle>
        <EmptyDescription>There is no page at this address.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button asChild>
          <Link to="/">Back to the mailroom</Link>
        </Button>
      </EmptyContent>
    </Empty>
  );
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    errorElement: <RouteErrorPage />,
    children: [
      { path: '/', element: <MailroomPage /> },
      { path: '/letters/:key', element: <LetterPage /> },
      { path: '/time-machine', element: <TimeMachinePage /> },
      { path: '/dear-santa', element: <DearSantaPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
