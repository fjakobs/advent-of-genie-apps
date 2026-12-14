import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { PropertySnapshot } from '../../../shared/travel';
import { api } from './api';

type SavedCtx = {
  saved: PropertySnapshot[];
  available: boolean;
  isSaved: (id: number) => boolean;
  toggle: (p: PropertySnapshot) => Promise<void>;
  pending: Set<number>;
  error: string | null;
};

const Ctx = createContext<SavedCtx | null>(null);

export function SavedProvider({ children }: { children: ReactNode }) {
  const [saved, setSaved] = useState<PropertySnapshot[]>([]);
  const [available, setAvailable] = useState(true);
  const [pending, setPending] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.saved().then((r) => setSaved(r.saved)).catch(() => setAvailable(false));
  }, []);

  const isSaved = (id: number) => saved.some((s) => s.propertyId === id);

  const toggle = async (p: PropertySnapshot) => {
      const wasSaved = saved.some((s) => s.propertyId === p.propertyId);
      setPending((x) => new Set(x).add(p.propertyId));
      setError(null);
      setSaved((x) => (wasSaved ? x.filter((s) => s.propertyId !== p.propertyId) : [p, ...x]));
      const done = () =>
        setPending((x) => {
          const n = new Set(x);
          n.delete(p.propertyId);
          return n;
        });
      await (wasSaved ? api.unsave(p.propertyId) : api.save(p)).then(done, (err: unknown) => {
        setSaved((x) => (wasSaved ? [p, ...x] : x.filter((s) => s.propertyId !== p.propertyId)));
        setError(err instanceof Error ? err.message : 'Could not update your saved stays');
        done();
      });
  };

  return <Ctx.Provider value={{ saved, available, isSaved, toggle, pending, error }}>{children}</Ctx.Provider>;
}

export function useSaved() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useSaved must be used inside SavedProvider');
  return ctx;
}
