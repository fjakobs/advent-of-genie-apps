import { createAuthClient } from '@neon/neon-js/auth';
import { BetterAuthReactAdapter } from '@neon/neon-js/auth/react/adapters';
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { AdventHeader } from './components/AdventHeader';

const authUrl = import.meta.env.VITE_NEON_AUTH_URL;
const auth = authUrl ? createAuthClient(authUrl, { adapter: BetterAuthReactAdapter({ fetchOptions: { credentials: 'include' } }) }) : null;

export function AuthGate({ children }: { children: ReactNode }) {
  const [signedIn, setSignedIn] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [signUp, setSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');

  const refresh = useCallback(async () => {
    if (!auth) { setLoading(false); return; }
    try {
      const result = await auth.getSession();
      const token = result.data?.session?.token;
      if (!token) { setSignedIn(false); return; }
      const response = await fetch('/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) });
      setSignedIn(response.ok);
      if (!response.ok) setMessage('Could not establish an app session. Please sign in again.');
    } catch { setSignedIn(false); setMessage('Could not contact Neon Auth. Check your connection.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 8 * 60 * 1000);
    const onFocus = () => { void refresh(); };
    window.addEventListener('focus', onFocus);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', onFocus); };
  }, [refresh]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!auth) return;
    setBusy(true); setMessage('');
    try {
      const result = signUp ? await auth.signUp.email({ email, password, name: email.split('@')[0] || 'User' }) : await auth.signIn.email({ email, password });
      if (result.error) { setMessage(result.error.message || 'Sign-in failed.'); return; }
      await refresh();
      if (signUp) setMessage('If email verification is required, check your inbox and then sign in.');
    } catch { setMessage('Could not sign in. Please try again.'); }
    finally { setBusy(false); }
  }
  async function signOut() {
    await fetch('/api/session', { method: 'DELETE' });
    try { await auth?.signOut(); } finally { setSignedIn(false); setPassword(''); }
  }
  if (loading) return <p className="p-8">Checking your session…</p>;
  if (signedIn) return <><div className="fixed right-4 top-2 z-50"><button className="rounded bg-background px-3 py-1 text-sm" onClick={() => void signOut()}>Sign out</button></div>{children}</>;
  return <div className="min-h-screen bg-background text-foreground">
    <AdventHeader appTitle="Christmas Party Fitting Room" day={8} />
    <main className="mx-auto max-w-md px-6 py-16">
      <h1 className="mb-3 text-3xl font-bold">{signUp ? 'Create an account' : 'Sign in'}</h1>
      <p className="mb-6 text-muted-foreground">Your wardrobe is available only to your account.</p>
      {!auth ? <p>Neon Auth is not configured. Set VITE_NEON_AUTH_URL and rebuild.</p> : <form className="grid gap-4" onSubmit={(e) => void submit(e)}>
        <label>Email<input className="mt-1 w-full rounded border border-border bg-background p-3" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label>Password<input className="mt-1 w-full rounded border border-border bg-background p-3" type="password" autoComplete={signUp ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
        {message && <p role="status">{message}</p>}
        <button className="rounded bg-foreground p-3 font-semibold text-background" type="submit" disabled={busy}>{busy ? 'Please wait…' : signUp ? 'Sign up' : 'Sign in'}</button>
        <button type="button" className="underline" onClick={() => { setSignUp(!signUp); setMessage(''); }}>{signUp ? 'Already have an account? Sign in' : 'Need an account? Sign up'}</button>
      </form>}
    </main>
  </div>;
}
