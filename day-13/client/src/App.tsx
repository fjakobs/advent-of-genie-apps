import { createBrowserRouter, isRouteErrorResponse, Link, RouterProvider, useRouteError } from 'react-router';
import { Button, Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from '@databricks/appkit-ui/react';
import { FileQuestionMark, TriangleAlert } from 'lucide-react';
import { Shell } from './components/Shell';
import { PrefsProvider } from './lib/prefs';
import { useI18n } from './lib/i18n';
import { LearnPage } from './pages/LearnPage';
import { ModulesPage } from './pages/modules/ModulesPage';
import { NewModulePage } from './pages/modules/NewModulePage';
import { ModuleDetailPage } from './pages/modules/ModuleDetailPage';
import { ProgressPage } from './pages/ProgressPage';
import { SettingsPage } from './pages/SettingsPage';
import { SessionPage } from './pages/session/SessionPage';

const router = createBrowserRouter([
  {
    element: <Shell />,
    errorElement: <RouteErrorPage />,
    children: [
      { path: '/', element: <LearnPage /> },
      { path: '/session', element: <SessionPage /> },
      { path: '/modules', element: <ModulesPage /> },
      { path: '/modules/new', element: <NewModulePage /> },
      { path: '/modules/:id', element: <ModuleDetailPage /> },
      { path: '/progress', element: <ProgressPage /> },
      { path: '/settings', element: <SettingsPage /> },
      { path: '*', element: <NotFound /> },
    ],
  },
]);

export default function App() {
  return (
    <PrefsProvider>
      <RouterProvider router={router} />
    </PrefsProvider>
  );
}

function RouteErrorPage() {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  return notFound ? <NotFound /> : <Problem />;
}

function Problem() {
  const { t } = useI18n();
  return (
    <Empty className="min-h-dvh">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <TriangleAlert />
        </EmptyMedia>
        <EmptyTitle>{t('errorGeneric')}</EmptyTitle>
      </EmptyHeader>
      <EmptyContent>
        <Button onClick={() => window.location.reload()}>{t('retry')}</Button>
      </EmptyContent>
    </Empty>
  );
}

function NotFound() {
  const { t } = useI18n();
  return (
    <Empty className="min-h-[60dvh]">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FileQuestionMark />
        </EmptyMedia>
        <EmptyTitle>404</EmptyTitle>
      </EmptyHeader>
      <EmptyContent>
        <Button asChild>
          <Link to="/">{t('navLearn')}</Link>
        </Button>
      </EmptyContent>
    </Empty>
  );
}
