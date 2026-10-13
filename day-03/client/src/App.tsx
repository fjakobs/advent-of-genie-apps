import { createBrowserRouter, RouterProvider, Outlet } from 'react-router';
import { createContext, useContext, useEffect, useState } from 'react';
import { api, type Me } from './lib/api';
import { ToastProvider, Spinner } from './components/ui';
import { Shell } from './components/Shell';
import { HomePage } from './pages/HomePage';
import { JoinPage } from './pages/JoinPage';
import { ExchangePage } from './pages/ExchangePage';

const MeContext = createContext<Me | null>(null);
export const useMe = () => useContext(MeContext);

function Root() {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .whoami()
      .then(setMe)
      .catch(() => setMe(null))
      .finally(() => setLoading(false));
  }, []);

  return (
    <ToastProvider>
      <MeContext.Provider value={me}>
        <Shell>
          {loading ? (
            <div
              style={{
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                gap: 10,
                padding: '80px 0',
                color: 'var(--ivory-muted)',
              }}
            >
              <Spinner /> Warming up the workshop…
            </div>
          ) : (
            <Outlet />
          )}
        </Shell>
      </MeContext.Provider>
    </ToastProvider>
  );
}

const router = createBrowserRouter([
  {
    element: <Root />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/e/:id', element: <ExchangePage /> },
      { path: '/join/:code', element: <JoinPage /> },
    ],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
