import { createBrowserRouter, isRouteErrorResponse, Link, RouterProvider, useRouteError } from 'react-router';
import { Button } from '@databricks/appkit-ui/react';
import { AdventHeader } from './components/AdventHeader';
import { CarolokePage } from './pages/caroloke/CarolokePage';
import { HomePage } from './pages/home/HomePage';
import { ScanPage } from './pages/scan/ScanPage';
import { SelfTestPage } from './pages/selftest/SelfTestPage';
import { SheetPage } from './pages/sheet/SheetPage';

function RouteError() {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  return (
    <div className="min-h-screen bg-oat">
      <AdventHeader />
      <main className="mx-auto flex max-w-xl flex-col items-center gap-4 px-4 py-20 text-center">
        <h1 className="text-3xl font-extrabold text-navy">{notFound ? 'This page isn’t on the programme' : 'The band missed a beat'}</h1>
        <p className="text-ink-muted">{notFound ? 'Head back to the stage to keep singing.' : 'Something went wrong. Reload or head back to the stage.'}</p>
        <Button asChild className="bg-cta text-snow hover:bg-cta-hover">
          <Link to="/">Back to the start</Link>
        </Button>
      </main>
    </div>
  );
}

const router = createBrowserRouter([
  { path: '/', element: <HomePage />, errorElement: <RouteError /> },
  { path: '/sing', element: <CarolokePage />, errorElement: <RouteError /> },
  { path: '/scan', element: <ScanPage />, errorElement: <RouteError /> },
  { path: '/sheet', element: <SheetPage />, errorElement: <RouteError /> },
  { path: '/selftest', element: <SelfTestPage />, errorElement: <RouteError /> },
  { path: '*', element: <RouteError /> },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
