import { useState } from 'react';
import { useNavigate } from 'react-router';
import { SlideBackdrop } from '../components/SlideBackdrop';
import { api } from '../lib/api';
import { getUsername, setUsername } from '../lib/identity';

export function JoinEntry() {
  const navigate = useNavigate();
  const [name, setName] = useState(getUsername() ?? '');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const submit = async () => {
    const cleanName = name.trim();
    const cleanCode = code.trim().toUpperCase();
    if (cleanName.length < 1) {
      setError('Please tell us your name so the board knows who you are.');
      return;
    }
    if (cleanCode.length < 4) {
      setError('Enter the 4-character code from the screen.');
      return;
    }
    setChecking(true);
    setError(null);
    try {
      const { exists } = await api.sessionExists(cleanCode);
      if (!exists) {
        setError("That session code wasn't found. Double-check the big screen.");
        return;
      }
      setUsername(cleanName);
      void navigate(`/j/${cleanCode}`);
    } catch {
      setError('Could not reach the session. Try again.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="relative flex-1">
      <SlideBackdrop image={undefined} accent="#5AA7D8">
        <div className="mx-auto flex h-full max-w-md flex-col justify-center px-6 py-10">
          <p className="text-[12px] font-bold uppercase tracking-[0.14em]" style={{ color: '#FFCC73' }}>
            Join the keynote
          </p>
          <h1 className="mt-3 text-4xl font-extrabold leading-tight" style={{ color: '#FFF8EB' }}>
            Take your seat on Santa&apos;s board
          </h1>
          <p className="mt-3 text-white/70">
            Enter your name and the session code shown on the presentation screen. No account needed.
          </p>

          <div className="glass-panel mt-8 rounded-2xl p-6">
            <label htmlFor="name" className="text-sm font-semibold text-white/80">
              Your name
            </label>
            <input
              id="name"
              value={name}
              onChange={(e) => setName(e.target.value.slice(0, 24))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submit();
              }}
              autoFocus
              autoComplete="off"
              placeholder="e.g. Jingle the Elf"
              className="mt-2 w-full rounded-xl border bg-white/10 px-4 py-3 text-lg text-white placeholder:text-white/30 focus:outline-none"
              style={{ borderColor: 'rgba(255,255,255,0.2)' }}
            />

            <label htmlFor="code" className="mt-5 block text-sm font-semibold text-white/80">
              Session code
            </label>
            <input
              id="code"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 4))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submit();
              }}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              placeholder="ABCD"
              className="font-mono-dm mt-2 w-full rounded-xl border bg-white/10 px-4 py-4 text-center text-3xl font-bold uppercase tracking-[0.4em] text-white placeholder:text-white/30 focus:outline-none"
              style={{ borderColor: 'rgba(255,255,255,0.2)' }}
            />

            {error && <p className="mt-3 text-sm" style={{ color: '#FF9A8C' }}>{error}</p>}
            <button
              onClick={() => void submit()}
              disabled={checking}
              className="mt-5 h-12 w-full rounded-xl text-base font-semibold disabled:opacity-60"
              style={{ background: '#FF3621', color: '#0B2026' }}
            >
              {checking ? 'Joining…' : 'Join session'}
            </button>
          </div>

          <button
            onClick={() => void navigate('/')}
            className="mt-6 text-sm text-white/60 underline underline-offset-4 hover:text-white"
          >
            ← Back to start
          </button>
        </div>
      </SlideBackdrop>
    </div>
  );
}
