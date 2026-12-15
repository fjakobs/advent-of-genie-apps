import { createBrowserRouter, RouterProvider, Outlet } from 'react-router';
import { AdventHeader } from './components/AdventHeader';
import { Home } from './pages/Home';
import { Presenter } from './pages/Presenter';
import { JoinEntry } from './pages/JoinEntry';
import { Participant } from './pages/Participant';

function Layout() {
  return (
    <div className="flex h-full min-h-screen flex-col bg-[var(--color-dark-stage)]">
      <AdventHeader appTitle="Santa's Keynote — Reindeer vs. Electric Drones" />
      <main className="flex flex-1 flex-col overflow-hidden">
        <Outlet />
      </main>
    </div>
  );
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <Home /> },
      { path: '/present', element: <Presenter /> },
      { path: '/join', element: <JoinEntry /> },
      { path: '/j/:code', element: <Participant /> },
    ],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
