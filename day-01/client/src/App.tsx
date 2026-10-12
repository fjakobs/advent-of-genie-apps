import { createBrowserRouter, RouterProvider, NavLink, Outlet } from 'react-router';
import { Camera, Images, PartyPopper } from 'lucide-react';
import { AdventHeader } from '@/components/AdventHeader';
import { Snowfall } from '@/components/Snowfall';
import { FairyLights, SparkleField } from '@/components/FairyLights';
import { UserProvider, useUser, displayName } from '@/components/UserProvider';
import { BoothPage } from '@/pages/BoothPage';
import { MyPhotosPage } from '@/pages/MyPhotosPage';
import { GalleryPage } from '@/pages/GalleryPage';

const APP_TITLE = 'Ugly Sweater Photo Booth';

const tabs = [
  { to: '/', label: 'Photo Booth', icon: Camera, end: true },
  { to: '/my-photos', label: 'My Photos', icon: Images, end: false },
  { to: '/gallery', label: 'Wall of Shame', icon: PartyPopper, end: false },
];

function tabClass({ isActive }: { isActive: boolean }) {
  return [
    'inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-colors duration-150 whitespace-nowrap',
    isActive
      ? 'bg-[var(--color-lava)] text-[var(--color-navy)] shadow-[0_0_24px_rgba(255,54,33,0.35)]'
      : 'text-[var(--color-ivory)]/80 hover:text-[var(--color-ivory)] bg-white/5 hover:bg-white/10 border border-[var(--panel-border)]',
  ].join(' ');
}

function SignedInBadge() {
  const { email, loading } = useUser();
  if (loading || !email) return null;
  return (
    <div className="inline-flex items-center gap-2 rounded-full border border-[var(--panel-border)] bg-white/5 px-3 py-1.5 text-xs text-[var(--color-ivory)]/85">
      <span className="h-2 w-2 rounded-full bg-[var(--success)]" />
      Signed in as <span className="font-semibold text-[var(--color-ivory)]">{displayName(email)}</span>
    </div>
  );
}

function Layout() {
  return (
    <div className="relative min-h-screen flex flex-col">
      <Snowfall />
      <AdventHeader appTitle={APP_TITLE} />

      <main className="relative z-10 flex-1 w-full">
        <div className="mx-auto w-full max-w-[1200px] px-4 sm:px-6 lg:px-8 pt-5 sm:pt-6 pb-16">
          {/* Fairy-light garland strung across the top */}
          <FairyLights />

          {/* Hero */}
          <section className="relative text-center pt-4">
            <SparkleField />
            <p className="text-[12px] font-bold uppercase tracking-[0.18em] text-[var(--color-gold)]">
              Day 01 · AI Photo Booth
            </p>
            <h1 className="mt-3 text-[clamp(34px,6vw,56px)] font-extrabold leading-[1.05] tracking-tight text-[var(--color-ivory)]">
              Ugly Sweater <span className="text-gradient-festive">Photo Booth</span>
            </h1>
            <p className="mt-4 text-base sm:text-lg text-[var(--color-ivory)]/75 max-w-2xl mx-auto">
              One photo. Zero fashion sense. Maximum Christmas magic.
            </p>
            <div className="mt-5 flex justify-center">
              <SignedInBadge />
            </div>
          </section>

          {/* Tabs */}
          <nav className="mt-8 flex flex-wrap items-center justify-center gap-2 sm:gap-3">
            {tabs.map((t) => (
              <NavLink key={t.to} to={t.to} end={t.end} className={tabClass}>
                <t.icon className="h-4 w-4" />
                {t.label}
              </NavLink>
            ))}
          </nav>

          <div className="mt-8 sm:mt-10">
            <Outlet />
          </div>

          <footer className="mt-16 border-t border-[var(--panel-border)] pt-6 text-center text-xs text-[var(--color-ivory)]/50">
            Advent of Genie Apps · Built with Databricks
          </footer>
        </div>
      </main>
    </div>
  );
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <BoothPage /> },
      { path: '/my-photos', element: <MyPhotosPage /> },
      { path: '/gallery', element: <GalleryPage /> },
    ],
  },
]);

export default function App() {
  return (
    <UserProvider>
      <RouterProvider router={router} />
    </UserProvider>
  );
}
