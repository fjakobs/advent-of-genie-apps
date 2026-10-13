import { useEffect, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router';
import { Calendar, Wallet, Gift, ArrowLeft } from 'lucide-react';
import { api, type JoinPreview } from '../lib/api';
import { useMe } from '../App';
import { Field, Spinner, useToast } from '../components/ui';
import { formatDate } from './HomePage';

export function JoinPage() {
  const { code = '' } = useParams();
  const me = useMe();
  const navigate = useNavigate();
  const toast = useToast();

  const [preview, setPreview] = useState<JoinPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [preferences, setPreferences] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .joinPreview(code)
      .then((p) => {
        setPreview(p);
        if (p.alreadyJoined) void navigate(`/e/${p.id}`, { replace: true });
      })
      .catch((e: unknown) => setError((e as Error).message));
  }, [code, navigate]);

  useEffect(() => {
    if (me) setDisplayName((n) => n || me.name);
  }, [me]);

  const join = async () => {
    if (!displayName.trim()) {
      toast.push('error', 'Please enter your name.');
      return;
    }
    setSaving(true);
    try {
      const { exchangeId } = await api.join(code, {
        displayName: displayName.trim(),
        preferences: preferences.trim() || undefined,
      });
      toast.push('success', "You're in! Add some ideas to your wishlist. 🎁");
      void navigate(`/e/${exchangeId}`);
    } catch (e) {
      toast.push('error', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (error) {
    return (
      <div className="panel-solid" style={{ padding: 40, maxWidth: 560, margin: '40px auto', textAlign: 'center' }}>
        <div style={{ fontSize: 48, marginBottom: 8 }}>🧦</div>
        <h1 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 8px' }}>Invite not found</h1>
        <p style={{ color: 'var(--ivory-muted)', margin: '0 0 24px' }}>{error}</p>
        <Link to="/" className="btn btn-ghost">
          <ArrowLeft size={16} /> Back home
        </Link>
      </div>
    );
  }

  if (!preview) {
    return (
      <div style={{ display: 'flex', gap: 10, color: 'var(--ivory-muted)', padding: 60, justifyContent: 'center' }}>
        <Spinner /> Opening your invitation…
      </div>
    );
  }

  const closed = preview.status !== 'open';

  return (
    <div style={{ maxWidth: 620, margin: '0 auto' }}>
      <Link to="/" className="btn btn-ghost" style={{ marginBottom: 20 }}>
        <ArrowLeft size={16} /> Home
      </Link>
      <div className="glass glass-xl pop-in" style={{ padding: 36, boxShadow: 'var(--shadow-card), var(--glow-gold)' }}>
        <span className="chip chip-gold" style={{ marginBottom: 16 }}>
          <Gift size={13} /> You're invited!
        </span>
        <h1 style={{ fontSize: 'clamp(28px,4vw,40px)', fontWeight: 800, letterSpacing: '-0.03em', margin: '0 0 12px' }}>
          {preview.name}
        </h1>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 20 }}>
          {preview.giftBudget && (
            <span className="chip">
              <Wallet size={12} /> {preview.giftBudget}
            </span>
          )}
          <span className="chip">
            <Calendar size={12} /> {formatDate(preview.exchangeDate)}
          </span>
        </div>
        {preview.instructions && (
          <div
            className="panel-solid"
            style={{ padding: 16, marginBottom: 24, fontSize: 14, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}
          >
            {preview.instructions}
          </div>
        )}

        {closed ? (
          <div className="toast toast-info" style={{ animation: 'none' }}>
            This exchange has already drawn names and isn't accepting new participants.
          </div>
        ) : (
          <>
            <Field label="Your name" help="How you'll appear to the group.">
              <input
                className="input"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Your name"
              />
            </Field>
            <Field label="Gift preferences (optional)" help="Hints for your Secret Santa — sizes, favorites, no-gos.">
              <textarea
                className="textarea"
                value={preferences}
                onChange={(e) => setPreferences(e.target.value)}
                placeholder="e.g. Love dark chocolate and good coffee. Allergic to wool."
              />
            </Field>
            <button className="btn btn-primary btn-lg" style={{ width: '100%' }} onClick={join} disabled={saving}>
              {saving ? <Spinner /> : <Gift size={18} />} Join the exchange
            </button>
          </>
        )}
      </div>
    </div>
  );
}
