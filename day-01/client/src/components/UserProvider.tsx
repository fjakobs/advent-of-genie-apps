import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { whoami } from '@/lib/api';

interface UserState {
  email: string | null;
  loading: boolean;
}

const UserContext = createContext<UserState>({ email: null, loading: true });

export function UserProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<UserState>({ email: null, loading: true });

  useEffect(() => {
    let active = true;
    whoami()
      .then((email) => active && setState({ email, loading: false }))
      .catch(() => active && setState({ email: null, loading: false }));
    return () => {
      active = false;
    };
  }, []);

  return <UserContext.Provider value={state}>{children}</UserContext.Provider>;
}

export function useUser(): UserState {
  return useContext(UserContext);
}

export function displayName(email: string): string {
  const name = email.split('@')[0] ?? email;
  return name
    .split(/[.\-_]/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ');
}
