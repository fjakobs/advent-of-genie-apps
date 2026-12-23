import { createAuthClient } from '@neon/neon-js/auth';
import { BetterAuthReactAdapter } from '@neon/neon-js/auth/react/adapters';
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { AdventHeader } from './components/AdventHeader';

/**
 * Neon Auth sign-in and admin approval (adapted from the Lexi port, day-13-neon). The app only
 * renders for approved users and admins; the server checks the same on every API request.
 */
const authUrl: string = import.meta.env.VITE_NEON_AUTH_URL ?? '';
const auth = authUrl ? createAuthClient(authUrl, { adapter: BetterAuthReactAdapter({ fetchOptions: { credentials: 'include' } }) }) : null;
type Access = 'signed-out' | 'pending' | 'approved' | 'admin' | 'denied' | 'unavailable';
type User = { id: string; name: string; email: string; role: string | null; banned: boolean | null };

const shell = 'min-h-screen bg-background text-foreground';
const main = 'mx-auto max-w-md px-4 py-8 sm:px-6 sm:py-16';
const inputClass = 'mt-1 w-full rounded-md border border-border bg-background p-3 text-base';
const primary = 'rounded-md bg-primary p-3 font-semibold text-primary-foreground disabled:opacity-60';

function AdminPage({ onClose }: { onClose: () => void }) {
  const [users, setUsers] = useState<User[]>([]);
  const [offset, setOffset] = useState(0);
  const [more, setMore] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/users?offset=${offset}`, { cache: 'no-store' });
      if (!res.ok) throw new Error();
      const data: { users: User[]; hasMore: boolean } = await res.json();
      setUsers(data.users);
      setMore(data.hasMore);
      setError('');
    } catch {
      setError('Unable to load users. Check your admin access and try again.');
    }
  }, [offset]);
  useEffect(() => {
    void load();
  }, [load]);
  async function setRole(user: User, role: 'approved' | 'user') {
    setBusy(true);
    setError('');
    try {
      // The app checks admin status on its API; Neon independently checks the admin's session.
      const gate = await fetch('/api/admin/users?offset=0', { cache: 'no-store' });
      if (!gate.ok) throw new Error('Admin access is required.');
      const result = await fetch(`${authUrl.replace(/\/$/, '')}/admin/set-role`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: user.id, role }),
      });
      if (!result.ok) throw new Error('Neon Auth could not change this role. Check your admin session.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to change role.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={shell}>
      <AdventHeader />
      <main className="mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-12">
        <button className="mb-6 underline" onClick={onClose}>Back to Caroloke</button>
        <h1 className="text-3xl font-bold">Manage access</h1>
        <p className="mt-3 text-muted-foreground">Approve people you know before they use Caroloke. Banned accounts stay blocked.</p>
        {error && <p role="alert" className="mt-4">{error}</p>}
        <ul className="mt-6 divide-y divide-border border-y border-border">
          {users.map((user) => (
            <li key={user.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
              <div>
                <p className="font-semibold">{user.name || user.email}</p>
                <p className="text-sm text-muted-foreground">
                  {user.email} · {user.banned ? 'Banned' : user.role === 'admin' ? 'Admin' : user.role === 'approved' ? 'Approved' : 'Waiting for approval'}
                </p>
              </div>
              {user.role !== 'admin' && !user.banned && (
                <button disabled={busy} className="rounded-md border border-border px-4 py-2 font-semibold" onClick={() => void setRole(user, user.role === 'approved' ? 'user' : 'approved')}>
                  {user.role === 'approved' ? 'Revoke' : 'Approve'}
                </button>
              )}
            </li>
          ))}
        </ul>
        <div className="mt-5 flex gap-4">
          <button className="underline disabled:opacity-40" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>Previous</button>
          <button className="underline disabled:opacity-40" disabled={!more} onClick={() => setOffset(offset + 50)}>Next</button>
        </div>
      </main>
    </div>
  );
}

export function AuthGate({ children }: { children: ReactNode }) {
  const [access, setAccess] = useState<Access>('signed-out');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [adminPage, setAdminPage] = useState(false);
  const [signUp, setSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [verification, setVerification] = useState(false);
  const [otp, setOtp] = useState('');
  const [message, setMessage] = useState('');

  const refresh = useCallback(async () => {
    if (!auth) {
      setLoading(false);
      return;
    }
    try {
      const result = await auth.getSession();
      const token = result.data?.session?.token;
      if (!token) {
        setAccess('signed-out');
        return;
      }
      const response = await fetch('/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) });
      if (!response.ok) {
        setAccess('signed-out');
        setMessage('Could not start an app session. Please sign in again.');
        return;
      }
      const check = await fetch('/api/access', { cache: 'no-store' });
      if (check.status === 403) {
        setAccess('denied');
        return;
      }
      if (!check.ok) {
        setAccess('unavailable');
        return;
      }
      const data: { role: Access } = await check.json();
      setAccess(['pending', 'approved', 'admin'].includes(data.role) ? data.role : 'denied');
    } catch {
      setAccess('unavailable');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
    // The app session cookie lasts 15 minutes; renew it while the tab is open.
    const timer = window.setInterval(() => void refresh(), 60 * 1000);
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh]);

  const otpRequest = (path: string, body: unknown) =>
    fetch(`${authUrl.replace(/\/$/, '')}${path}`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!auth) return;
    setBusy(true);
    setMessage('');
    try {
      const result = signUp ? await auth.signUp.email({ email, password, name: email.split('@')[0] || 'Singer' }) : await auth.signIn.email({ email, password });
      if (result.error) {
        setMessage('Could not sign in. Please try again.');
        return;
      }
      if (signUp && !result.data?.token) {
        const sent = await otpRequest('/email-otp/send-verification-otp', { email, type: 'email-verification' });
        setVerification(true);
        setMessage(sent.ok ? 'Check your email for a verification code.' : 'Could not send a verification code. Try sending it again.');
        return;
      }
      await refresh();
    } catch {
      setMessage('Could not sign in. Please try again.');
    } finally {
      setBusy(false);
    }
  }
  async function verifyEmail(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const result = await otpRequest('/email-otp/verify-email', { email, otp });
      if (!result.ok) {
        setMessage('Verification failed. Check the code or request a new one.');
        return;
      }
      setVerification(false);
      setSignUp(false);
      setMessage('Email verified. Sign in to continue.');
      await refresh();
    } catch {
      setMessage('Could not verify the code. Please try again.');
    } finally {
      setBusy(false);
    }
  }
  async function sendCode() {
    if (!email) {
      setMessage('Enter your email address first.');
      return;
    }
    setBusy(true);
    try {
      const result = await otpRequest('/email-otp/send-verification-otp', { email, type: 'email-verification' });
      if (!result.ok) {
        setMessage('Could not send a code. Please try again.');
        return;
      }
      setVerification(true);
      setMessage('Check your email for a verification code.');
    } catch {
      setMessage('Could not send a code. Please try again.');
    } finally {
      setBusy(false);
    }
  }
  async function googleSignIn() {
    if (!auth) return;
    setBusy(true);
    setMessage('');
    try {
      const result = await auth.signIn.social({ provider: 'google', callbackURL: window.location.origin });
      if (result.error) setMessage('Could not sign in. Please try again.');
    } catch {
      setMessage('Could not start Google sign-in. Please try again.');
    } finally {
      setBusy(false);
    }
  }
  async function signOut() {
    await fetch('/api/session', { method: 'DELETE' });
    try {
      await auth?.signOut();
    } finally {
      setAccess('signed-out');
      setAdminPage(false);
      setPassword('');
    }
  }

  if (loading) return <p className="p-8">Checking your session…</p>;
  if (access === 'admin' && adminPage) return <AdminPage onClose={() => setAdminPage(false)} />;
  if (access === 'approved' || access === 'admin') {
    return (
      <>
        {children}
        <div className="no-print fixed right-3 bottom-3 z-50 flex gap-3 rounded-full border border-border bg-background/90 px-4 py-1.5 text-xs shadow-sm backdrop-blur">
          {access === 'admin' && <button className="underline" onClick={() => setAdminPage(true)}>Manage access</button>}
          <button className="underline" onClick={() => void signOut()}>Sign out</button>
        </div>
      </>
    );
  }
  if (access !== 'signed-out') {
    const title = access === 'pending' ? 'Waiting for approval' : access === 'denied' ? 'Access denied' : 'Unable to check access';
    const text =
      access === 'pending'
        ? 'An administrator must approve your account before you can use Caroloke.'
        : access === 'denied'
          ? 'This account cannot use Caroloke. Contact an administrator.'
          : 'Please check your connection and try again.';
    return (
      <div className={shell}>
        <AdventHeader />
        <main className={main}>
          <h1 className="mb-3 text-3xl font-bold">{title}</h1>
          <p className="mb-6 text-muted-foreground">{text}</p>
          <div className="flex gap-5">
            <button className="underline" onClick={() => void refresh()}>Check again</button>
            <button className="underline" onClick={() => void signOut()}>Sign out</button>
          </div>
        </main>
      </div>
    );
  }
  return (
    <div className={shell}>
      <AdventHeader />
      <main className={main}>
        <h1 className="mb-3 text-3xl font-bold">{signUp ? 'Create an account' : 'Sign in to Caroloke'}</h1>
        <p className="mb-6 text-muted-foreground">An administrator must approve your account before you can use Caroloke.</p>
        {!auth ? (
          <p>Neon Auth is not configured. Set VITE_NEON_AUTH_URL and rebuild.</p>
        ) : verification ? (
          <form className="grid gap-4" onSubmit={(e) => void verifyEmail(e)}>
            <p>Enter the code sent to {email}.</p>
            <label>
              Verification code
              <input className={inputClass} autoComplete="one-time-code" inputMode="numeric" value={otp} onChange={(e) => setOtp(e.target.value)} required />
            </label>
            {message && <p role="status">{message}</p>}
            <button className={primary} disabled={busy}>Verify email</button>
            <button type="button" className="underline" disabled={busy} onClick={() => void sendCode()}>Send another code</button>
            <button type="button" className="underline" onClick={() => setVerification(false)}>Back to sign in</button>
          </form>
        ) : (
          <form className="grid gap-4" onSubmit={(e) => void submit(e)}>
            <button type="button" className="rounded-md border border-border p-3 font-semibold" disabled={busy} onClick={() => void googleSignIn()}>Continue with Google</button>
            <p className="text-center text-sm text-muted-foreground">or use email</p>
            <label>
              Email
              <input className={inputClass} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </label>
            <label>
              Password
              <input className={inputClass} type="password" autoComplete={signUp ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} required />
            </label>
            {message && <p role="status">{message}</p>}
            <button className={primary} type="submit" disabled={busy}>{busy ? 'Please wait…' : signUp ? 'Sign up' : 'Sign in'}</button>
            <button type="button" className="underline" onClick={() => { setSignUp(!signUp); setMessage(''); }}>
              {signUp ? 'Already have an account? Sign in' : 'Need an account? Sign up'}
            </button>
            {!signUp && <button type="button" className="underline" disabled={busy} onClick={() => void sendCode()}>Send email verification code</button>}
          </form>
        )}
      </main>
    </div>
  );
}
