import { createBrowserRouter, RouterProvider, type RouteObject } from 'react-router';
import HomePage from './pages/home/HomePage';
import { RouteErrorPage } from './RouteErrorPage';

const routes: RouteObject[] = [{ path: '/', element: <HomePage />, errorElement: <RouteErrorPage /> }];

// Development-only host that previews the Genie One (MCP App) views.
if (import.meta.env.DEV) {
  routes.push({
    path: '/mcp-preview',
    lazy: async () => ({ Component: (await import('./pages/mcp-preview/McpPreviewPage')).default }),
    errorElement: <RouteErrorPage />,
  });
}

const router = createBrowserRouter(routes);

export default function App() {
  return <RouterProvider router={router} />;
}
