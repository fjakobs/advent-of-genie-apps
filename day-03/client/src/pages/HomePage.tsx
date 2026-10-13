import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Gift, Plus, Ticket, Calendar, Wallet, Users, Crown } from 'lucide-react';
import { api, type ExchangeSummary } from '../lib/api';
import { useMe } from '../App';
import { Modal, Field, Spinner, useToast } from '../components/ui';

export function formatDate(iso: string | null): string {
  if (!iso) return 'No date set';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'No date set';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function HomePage() {
  const me = useMe();
  const navigate = useNavigate();
  const toast = useToast();
  const [exchanges, setExchanges] = useState<ExchangeSummary[] | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);

  const load = useCallback(() => {
    api
      .listExchanges()
      .then(setExchanges)
      .catch((e: unknown) => toast.push('error', (e as Error).message));
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div>
      <Hero onCreate={() => setCreateOpen(true)} onJoin={() => setJoinOpen(true)} name={me?.name} />

      <section style={{ marginTop: 48 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 20,
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <h2 style={{ fontSize: 28, fontWeight: 700, margin: 0, letterSpacing: '-0.02em' }}>Your exchanges</h2>
          <div style={{ display: 'flex', gap: 12 }}>
            <button className="btn btn-ghost" onClick={() => setJoinOpen(true)}>
              <Ticket size={16} /> Enter invite code
            </button>
            <button className="btn btn-primary" onClick={() => setCreateOpen(true)}>
              <Plus size={16} /> New exchange
            </button>
          </div>
        </div>

        {exchanges === null ? (
          <div style={{ display: 'flex', gap: 10, color: 'var(--ivory-muted)', padding: 24 }}>
            <Spinner /> Loading your exchanges…
          </div>
        ) : exchanges.length === 0 ? (
          <EmptyState onCreate={() => setCreateOpen(true)} />
        ) : (
          <div
            style={{
              display: 'grid',
              gap: 24,
              gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
            }}
          >
            {exchanges.map((ex) => (
              <ExchangeCard key={ex.id} ex={ex} onOpen={() => navigate(`/e/${ex.id}`)} />
            ))}
          </div>
        )}
      </section>

      <CreateModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        defaultName={me?.name ?? ''}
        onCreated={(ex) => {
          setCreateOpen(false);
          toast.push('success', `“${ex.name}” is ready — invite your crew!`);
          void navigate(`/e/${ex.id}`);
        }}
      />
      <JoinModal open={joinOpen} onClose={() => setJoinOpen(false)} />
    </div>
  );
}

function Hero({ onCreate, onJoin, name }: { onCreate: () => void; onJoin: () => void; name?: string }) {
  return (
    <section
      className="glass glass-xl pop-in"
      style={{
        padding: 40,
        position: 'relative',
        overflow: 'hidden',
        boxShadow: 'var(--shadow-card), var(--glow-gold)',
      }}
    >
      <div
        aria-hidden
        style={{
          position: 'absolute',
          right: -40,
          top: -40,
          fontSize: 220,
          opacity: 0.14,
          transform: 'rotate(-12deg)',
          pointerEvents: 'none',
        }}
      >
        🎁
      </div>
      <div style={{ position: 'relative', maxWidth: 680 }}>
        <span className="chip chip-gold" style={{ marginBottom: 16 }}>
          <Gift size={13} /> Secret Santa, made magical
        </span>
        <h1
          style={{
            fontSize: 'clamp(34px, 5vw, 52px)',
            lineHeight: 1.05,
            fontWeight: 800,
            letterSpacing: '-0.035em',
            margin: '0 0 16px',
            color: 'var(--ivory)',
          }}
        >
          {name ? `Hi ${name.split(' ')[0]}, ` : ''}
          gather your crew for a <span style={{ color: 'var(--highlight-gold)' }}>joyful gift swap</span>.
        </h1>
        <p style={{ fontSize: 18, lineHeight: 1.5, color: 'var(--ivory-muted)', margin: '0 0 28px' }}>
          Create an exchange, invite friends with a link, build wishlists, and let the elves draw names — with
          assignments kept secret from everyone, even you.
        </p>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          <button className="btn btn-primary btn-lg" onClick={onCreate}>
            <Plus size={18} /> Create an exchange
          </button>
          <button className="btn btn-gold btn-lg" onClick={onJoin}>
            <Ticket size={18} /> I have an invite code
          </button>
        </div>
      </div>
    </section>
  );
}

function EmptyState({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="panel-solid" style={{ padding: 48, textAlign: 'center', border: '1px dashed var(--panel-border)' }}>
      <div style={{ fontSize: 56, marginBottom: 8 }}>🎄</div>
      <h3 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 8px' }}>No exchanges yet</h3>
      <p style={{ color: 'var(--ivory-muted)', margin: '0 0 24px' }}>
        Start your first Secret Santa and the magic begins.
      </p>
      <button className="btn btn-primary" onClick={onCreate}>
        <Plus size={16} /> Create your first exchange
      </button>
    </div>
  );
}

function ExchangeCard({ ex, onOpen }: { ex: ExchangeSummary; onOpen: () => void }) {
  return (
    <button
      onClick={onOpen}
      className="glass"
      style={{
        textAlign: 'left',
        padding: 24,
        cursor: 'pointer',
        color: 'inherit',
        display: 'flex',
        flexDirection: 'column',
        gap: 14,
        transition: 'transform 160ms ease, box-shadow 160ms ease',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.transform = 'translateY(-2px)';
        e.currentTarget.style.boxShadow = 'var(--shadow-hover)';
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.transform = '';
        e.currentTarget.style.boxShadow = 'var(--shadow-card)';
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
        <h3 style={{ fontSize: 20, fontWeight: 700, margin: 0, flex: 1, letterSpacing: '-0.01em' }}>{ex.name}</h3>
        <span className={ex.status === 'drawn' ? 'chip chip-gold' : 'chip chip-green'}>
          {ex.status === 'drawn' ? '✓ Drawn' : 'Open'}
        </span>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {ex.isOrganizer && (
          <span className="chip chip-gold">
            <Crown size={12} /> Organizer
          </span>
        )}
        <span className="chip">
          <Users size={12} /> {ex.participantCount}
        </span>
        {ex.giftBudget && (
          <span className="chip">
            <Wallet size={12} /> {ex.giftBudget}
          </span>
        )}
        <span className="chip">
          <Calendar size={12} /> {formatDate(ex.exchangeDate)}
        </span>
      </div>
    </button>
  );
}

function CreateModal({
  open,
  onClose,
  defaultName,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  defaultName: string;
  onCreated: (ex: ExchangeSummary) => void;
}) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [organizerName, setOrganizerName] = useState('');
  const [giftBudget, setGiftBudget] = useState('');
  const [exchangeDate, setExchangeDate] = useState('');
  const [instructions, setInstructions] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setName('');
      setOrganizerName(defaultName);
      setGiftBudget('');
      setExchangeDate('');
      setInstructions('');
    }
  }, [open, defaultName]);

  const submit = async () => {
    if (!name.trim()) {
      toast.push('error', 'Give your exchange a name first.');
      return;
    }
    setSaving(true);
    try {
      const ex = await api.createExchange({
        name,
        organizerName: organizerName.trim() || undefined,
        giftBudget: giftBudget.trim() || undefined,
        exchangeDate: exchangeDate || undefined,
        instructions: instructions.trim() || undefined,
      });
      onCreated(ex);
    } catch (e) {
      toast.push('error', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="🎁 Create a Secret Santa"
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={submit} disabled={saving}>
            {saving ? <Spinner /> : <Plus size={16} />} Create exchange
          </button>
        </>
      }
    >
      <Field label="Exchange name">
        <input
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Team Holiday Swap 2026"
          autoFocus
        />
      </Field>
      <Field label="Your display name" help="How you'll appear to other participants.">
        <input
          className="input"
          value={organizerName}
          onChange={(e) => setOrganizerName(e.target.value)}
          placeholder="Your name"
        />
      </Field>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <Field label="Gift budget">
          <input
            className="input"
            value={giftBudget}
            onChange={(e) => setGiftBudget(e.target.value)}
            placeholder="e.g. $25"
          />
        </Field>
        <Field label="Exchange date">
          <input className="input" type="date" value={exchangeDate} onChange={(e) => setExchangeDate(e.target.value)} />
        </Field>
      </div>
      <Field label="Instructions (optional)" help="Anything participants should know.">
        <textarea
          className="textarea"
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          placeholder="Where and when you'll meet, theme ideas, ground rules…"
        />
      </Field>
    </Modal>
  );
}

function JoinModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  useEffect(() => {
    if (open) setCode('');
  }, [open]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="🎟️ Enter your invite code"
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-gold"
            onClick={() => code.trim() && navigate(`/join/${code.trim().toUpperCase()}`)}
            disabled={!code.trim()}
          >
            <Ticket size={16} /> Continue
          </button>
        </>
      }
    >
      <Field label="Invite code" help="Ask the organizer for the 7-character code.">
        <input
          className="input mono"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="ABC1234"
          style={{ letterSpacing: '0.2em', textTransform: 'uppercase', fontSize: 18 }}
          autoFocus
          onKeyDown={(e) => {
            if (e.key === 'Enter' && code.trim()) void navigate(`/join/${code.trim().toUpperCase()}`);
          }}
        />
      </Field>
    </Modal>
  );
}
