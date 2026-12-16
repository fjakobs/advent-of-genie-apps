import { createBrowserRouter, RouterProvider } from 'react-router';
import HomePage from './pages/home/HomePage';
import { RouteErrorPage } from './RouteErrorPage';

// One route per design page, written by the connect-data skill.
const router = createBrowserRouter([
  { path: '/', element: <HomePage />, errorElement: <RouteErrorPage /> },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
