import { createContext, useContext, type ReactNode } from 'react';

export const APP_TITLE = 'Lexi — Learn. Remember. Repeat.';

/** Session actions for the signed-in app, provided by AuthGate. */
export type Session = { isAdmin: boolean; openAdmin: () => void; signOut: () => void };
export const SessionContext = createContext<Session | null>(null);
export const useSession = () => useContext(SessionContext);

export function Wordmark() {
  return (
    <span className="inline-flex items-baseline gap-3"><span className="text-[22px] font-extrabold tracking-[-0.03em] italic">lexi<span className="text-primary">.</span></span><span className="hidden text-xs font-medium text-muted-foreground min-[360px]:inline">Learn. Remember. Repeat.</span></span>
  );
}

/**
 * Sticky top bar, sized for phones first: 56px tall plus the notch inset,
 * 64px from the `sm` breakpoint up.
 */
export function AppBar({ brand, children }: { brand?: ReactNode; children?: ReactNode }) {
  return (
    <header className="app-bar sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <div className="mx-auto flex h-14 max-w-[1200px] items-center justify-between gap-2 px-4 sm:h-16 sm:gap-4 sm:px-6 lg:px-8">
        <div className="min-w-0 truncate">
          {brand ?? <Wordmark />}
          <h1 className="sr-only">{APP_TITLE}</h1>
        </div>
        {children && <div className="flex shrink-0 items-center gap-1">{children}</div>}
      </div>
    </header>
  );
}
