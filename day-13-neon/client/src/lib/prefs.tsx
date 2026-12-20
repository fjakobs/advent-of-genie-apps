import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, MeSchema, PrefsSchema, type Prefs } from './api';
import { I18nProvider, type UiLang } from './i18n';

const DEFAULT_PREFS: Prefs = {
  uiLang: 'en',
  sessionSize: 20,
  newPerSession: 8,
  retention: 0.9,
  style: 'mixed',
  autoSpeak: false,
  strictAccents: true,
};

const CACHE_KEY = 'lexi.prefs';

function cachedPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const parsed = PrefsSchema.safeParse(raw ? JSON.parse(raw) : null);
    if (parsed.success) return parsed.data;
  } catch {
    // ignore unreadable cache
  }
  const nav = typeof navigator !== 'undefined' ? navigator.language.slice(0, 2) : 'en';
  const uiLang: UiLang = nav === 'nl' || nav === 'de' ? nav : 'en';
  return { ...DEFAULT_PREFS, uiLang };
}

interface PrefsCtx {
  prefs: Prefs;
  user: string | null;
  error: string | null;
  update: (patch: Partial<Prefs>) => Promise<void>;
}

const Ctx = createContext<PrefsCtx>({ prefs: DEFAULT_PREFS, user: null, error: null, update: () => Promise.resolve() });

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>(cachedPrefs);
  const [user, setUser] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.get('/api/me', MeSchema).then(
      (me) => {
        setUser(me.user);
        setPrefs(me.prefs);
        localStorage.setItem(CACHE_KEY, JSON.stringify(me.prefs));
      },
      (e: unknown) => setError(e instanceof Error ? e.message : 'Error'),
    );
  }, []);

  useEffect(() => {
    document.documentElement.lang = prefs.uiLang;
  }, [prefs.uiLang]);

  const update = async (patch: Partial<Prefs>) => {
    setPrefs((p) => {
      const next = { ...p, ...patch };
      localStorage.setItem(CACHE_KEY, JSON.stringify(next));
      return next;
    });
    const saved = await api.send('PUT', '/api/prefs', patch, PrefsSchema);
    setPrefs(saved);
    localStorage.setItem(CACHE_KEY, JSON.stringify(saved));
  };

  return (
    <Ctx.Provider value={{ prefs, user, error, update }}>
      <I18nProvider lang={prefs.uiLang}>{children}</I18nProvider>
    </Ctx.Provider>
  );
}

export const usePrefs = () => useContext(Ctx);
