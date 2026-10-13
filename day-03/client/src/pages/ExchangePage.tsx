import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useNavigate, useParams, Link } from 'react-router';
import {
  ArrowLeft,
  Calendar,
  Wallet,
  Crown,
  Users,
  Gift,
  Link2,
  Copy,
  Check,
  Plus,
  Trash2,
  Shuffle,
  RotateCcw,
  Sparkles,
  ShieldCheck,
  Send,
  ListChecks,
  Ban,
  UserCircle2,
} from 'lucide-react';
import {
  api,
  type ExchangeDetail,
  type WishlistItem,
  type Message,
  GIFT_STATUS_META,
  GIFT_STATUS_ORDER,
} from '../lib/api';
import { Modal, Field, Spinner, useToast } from '../components/ui';
import { formatDate } from './HomePage';

type Tab = 'overview' | 'participants' | 'wishlist' | 'exclusions' | 'match' | 'messages';

export function ExchangePage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [detail, setDetail] = useState<ExchangeDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('overview');

  const load = useCallback(async () => {
    try {
      setDetail(await api.getExchange(id));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) {
    return (
      <div className="panel-solid" style={{ padding: 40, maxWidth: 560, margin: '40px auto', textAlign: 'center' }}>
        <div style={{ fontSize: 48, marginBottom: 8 }}>🚫</div>
        <h1 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 8px' }}>Can't open this exchange</h1>
        <p style={{ color: 'var(--ivory-muted)', margin: '0 0 24px' }}>{error}</p>
        <Link to="/" className="btn btn-ghost">
          <ArrowLeft size={16} /> Back home
        </Link>
      </div>
    );
  }

  if (!detail) {
    return (
      <div style={{ display: 'flex', gap: 10, color: 'var(--ivory-muted)', padding: 60, justifyContent: 'center' }}>
        <Spinner /> Unwrapping the details…
      </div>
    );
  }

  const { exchange, isOrganizer, me } = detail;
  const drawn = exchange.status === 'drawn';

  const tabs: { key: Tab; label: string; icon: ReactNode; show: boolean }[] = [
    { key: 'overview', label: 'Overview', icon: <Gift size={15} />, show: true },
    { key: 'participants', label: 'Participants', icon: <Users size={15} />, show: true },
    { key: 'wishlist', label: 'My wishlist', icon: <ListChecks size={15} />, show: !!me },
    { key: 'exclusions', label: 'Exclusions', icon: <Ban size={15} />, show: isOrganizer },
    { key: 'match', label: 'My match', icon: <Sparkles size={15} />, show: !!me && drawn },
    { key: 'messages', label: 'Messages', icon: <Send size={15} />, show: !!me && drawn },
  ];
  const visibleTabs = tabs.filter((t) => t.show);
  const activeTab = visibleTabs.some((t) => t.key === tab) ? tab : 'overview';

  return (
    <div>
      <Link to="/" className="btn btn-ghost" style={{ marginBottom: 20 }}>
        <ArrowLeft size={16} /> All exchanges
      </Link>

      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14, flexWrap: 'wrap', marginBottom: 8 }}>
        <h1 style={{ fontSize: 'clamp(28px,4vw,40px)', fontWeight: 800, letterSpacing: '-0.03em', margin: 0, flex: 1 }}>
          {exchange.name}
        </h1>
        <span className={drawn ? 'chip chip-gold' : 'chip chip-green'} style={{ height: 30, marginTop: 8 }}>
          {drawn ? '✓ Names drawn' : 'Open for joining'}
        </span>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 24 }}>
        {isOrganizer && (
          <span className="chip chip-gold">
            <Crown size={12} /> You organize this
          </span>
        )}
        {exchange.giftBudget && (
          <span className="chip">
            <Wallet size={12} /> {exchange.giftBudget}
          </span>
        )}
        <span className="chip">
          <Calendar size={12} /> {formatDate(exchange.exchangeDate)}
        </span>
        <span className="chip">
          <Users size={12} /> {detail.participants.length} joined
        </span>
      </div>

      {/* Tabs */}
      <div
        style={{
          display: 'flex',
          gap: 6,
          flexWrap: 'wrap',
          borderBottom: '1px solid var(--panel-border)',
          marginBottom: 24,
          paddingBottom: 2,
        }}
      >
        {visibleTabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className="btn"
            style={{
              height: 40,
              background: activeTab === t.key ? 'rgba(232,184,90,0.14)' : 'transparent',
              border: 'none',
              borderBottom: activeTab === t.key ? '2px solid var(--color-gold)' : '2px solid transparent',
              borderRadius: '8px 8px 0 0',
              color: activeTab === t.key ? 'var(--highlight-gold)' : 'var(--ivory-muted)',
              fontWeight: activeTab === t.key ? 700 : 600,
            }}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'overview' && (
        <OverviewTab detail={detail} onChanged={load} onDeleted={() => navigate('/')} setTab={setTab} />
      )}
      {activeTab === 'participants' && <ParticipantsTab detail={detail} />}
      {activeTab === 'wishlist' && <WishlistTab detail={detail} onChanged={load} />}
      {activeTab === 'exclusions' && <ExclusionsTab detail={detail} onChanged={load} />}
      {activeTab === 'match' && <MatchTab detail={detail} onChanged={load} />}
      {activeTab === 'messages' && <MessagesTab detail={detail} onChanged={load} />}
    </div>
  );
}

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="glass" style={{ padding: 24, marginBottom: 24 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <h2 style={{ fontSize: 20, fontWeight: 700, margin: 0, flex: 1 }}>{title}</h2>
        {aside}
      </div>
      {children}
    </div>
  );
}

/* --------------------------------- Overview -------------------------------- */
function OverviewTab({
  detail,
  onChanged,
  onDeleted,
  setTab,
}: {
  detail: ExchangeDetail;
  onChanged: () => void;
  onDeleted: () => void;
  setTab: (t: Tab) => void;
}) {
  const toast = useToast();
  const { exchange, isOrganizer, participants } = detail;
  const drawn = exchange.status === 'drawn';
  const [copied, setCopied] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const link = `${window.location.origin}/join/${exchange.joinCode}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      toast.push('success', 'Invite link copied!');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.push('info', link);
    }
  };

  const runDraw = async () => {
    setDrawing(true);
    try {
      await api.draw(exchange.id);
      toast.push('success', '🎉 Names drawn! Everyone can now reveal their match.');
      onChanged();
      setTab('match');
    } catch (e) {
      toast.push('error', (e as Error).message);
    } finally {
      setDrawing(false);
    }
  };

  const withWishlist = participants.filter((p) => p.wishlistCount > 0).length;

  return (
    <div>
      {exchange.instructions && (
        <Section title="Instructions from the organizer">
          <p style={{ whiteSpace: 'pre-wrap', lineHeight: 1.6, margin: 0, color: 'var(--ivory)' }}>
            {exchange.instructions}
          </p>
        </Section>
      )}

      {!drawn && (
        <Section title="Invite your crew">
          <p style={{ color: 'var(--ivory-muted)', marginTop: 0 }}>
            Share this link or code. Anyone who opens it can join with their name and gift preferences.
          </p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <div
              className="panel-solid mono"
              style={{ padding: '12px 16px', flex: 1, minWidth: 220, display: 'flex', alignItems: 'center', gap: 10 }}
            >
              <Link2 size={16} style={{ color: 'var(--highlight-gold)', flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{link}</span>
            </div>
            <button className="btn btn-gold" onClick={copy}>
              {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? 'Copied' : 'Copy link'}
            </button>
          </div>
          <div style={{ marginTop: 14, display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="text-muted" style={{ fontSize: 13 }}>
              Invite code
            </span>
            <span className="chip chip-gold mono" style={{ fontSize: 15, letterSpacing: '0.18em', height: 32 }}>
              {exchange.joinCode}
            </span>
          </div>
        </Section>
      )}

      {isOrganizer && (
        <Section title="Organizer controls">
          {!drawn ? (
            <>
              <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', marginBottom: 20 }}>
                <Stat label="Participants joined" value={participants.length} />
                <Stat label="Wishlists started" value={`${withWishlist}/${participants.length}`} />
                <Stat label="Exclusion rules" value={detail.exclusions.length} />
              </div>
              <p style={{ color: 'var(--ivory-muted)', marginTop: 0 }}>
                When everyone has joined, draw names. The elves respect every exclusion and keep all assignments secret
                — even from you.
              </p>
              <button
                className="btn btn-primary btn-lg"
                onClick={runDraw}
                disabled={drawing || participants.length < 2}
              >
                {drawing ? <Spinner /> : <Shuffle size={18} />} Draw names
              </button>
              {participants.length < 2 && (
                <p className="text-muted" style={{ fontSize: 13, marginBottom: 0 }}>
                  You need at least 2 participants to draw.
                </p>
              )}
            </>
          ) : (
            <>
              <p style={{ marginTop: 0, color: 'var(--ivory-muted)' }}>
                Names are drawn. Participants can reveal their match and start chatting. Resetting clears all
                assignments and messages so you can draw again.
              </p>
              <button className="btn btn-danger" onClick={() => setConfirmReset(true)}>
                <RotateCcw size={16} /> Reset the draw
              </button>
            </>
          )}

          <div style={{ borderTop: '1px solid var(--panel-border)', marginTop: 24, paddingTop: 20 }}>
            <button className="btn btn-danger" onClick={() => setConfirmDelete(true)}>
              <Trash2 size={16} /> Delete this exchange
            </button>
          </div>
        </Section>
      )}

      <div
        className="panel-solid"
        style={{
          padding: 16,
          display: 'flex',
          gap: 10,
          alignItems: 'flex-start',
          fontSize: 13,
          color: 'var(--ivory-muted)',
        }}
      >
        <ShieldCheck size={18} style={{ color: 'var(--color-evergreen)', flexShrink: 0, marginTop: 1 }} />
        <span>
          <strong style={{ color: 'var(--ivory)' }}>Assignments stay secret.</strong> Each person can only ever see
          their own match — not even the organizer can see who gives to whom.
        </span>
      </div>

      <Modal
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title="Reset the draw?"
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setConfirmReset(false)}>
              Keep draw
            </button>
            <button
              className="btn btn-danger"
              onClick={async () => {
                try {
                  await api.resetDraw(exchange.id);
                  toast.push('info', 'Draw reset. You can edit exclusions and draw again.');
                  setConfirmReset(false);
                  onChanged();
                } catch (e) {
                  toast.push('error', (e as Error).message);
                }
              }}
            >
              <RotateCcw size={16} /> Reset draw
            </button>
          </>
        }
      >
        <p style={{ margin: 0, color: 'var(--ivory-muted)' }}>
          This permanently clears all assignments and anonymous messages. Everyone will need to reveal a new match after
          you draw again.
        </p>
      </Modal>

      <Modal
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete this exchange?"
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setConfirmDelete(false)}>
              Cancel
            </button>
            <button
              className="btn btn-danger"
              onClick={async () => {
                try {
                  await api.deleteExchange(exchange.id);
                  toast.push('info', 'Exchange deleted.');
                  onDeleted();
                } catch (e) {
                  toast.push('error', (e as Error).message);
                }
              }}
            >
              <Trash2 size={16} /> Delete forever
            </button>
          </>
        }
      >
        <p style={{ margin: 0, color: 'var(--ivory-muted)' }}>
          This removes <strong style={{ color: 'var(--ivory)' }}>{exchange.name}</strong> and all its participants,
          wishlists, assignments and messages. This cannot be undone.
        </p>
      </Modal>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <div className="mono" style={{ fontSize: 32, fontWeight: 700, lineHeight: 1, color: 'var(--highlight-gold)' }}>
        {value}
      </div>
      <div className="text-muted" style={{ fontSize: 13, marginTop: 4 }}>
        {label}
      </div>
    </div>
  );
}

/* ------------------------------- Participants ------------------------------ */
function ParticipantsTab({ detail }: { detail: ExchangeDetail }) {
  const { participants, exchange } = detail;
  const drawn = exchange.status === 'drawn';
  return (
    <Section
      title={`Participants (${participants.length})`}
      aside={
        <span className="text-muted" style={{ fontSize: 13 }}>
          Progress — never assignments
        </span>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {participants.map((p) => {
          const status = p.giftStatus ? GIFT_STATUS_META[p.giftStatus] : null;
          return (
            <div
              key={p.id}
              className="panel-solid"
              style={{ padding: 16, display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}
            >
              <UserCircle2 size={34} style={{ color: 'var(--ivory-muted)', flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 160 }}>
                <div style={{ fontWeight: 700, fontSize: 16 }}>
                  {p.displayName}
                  {p.isMe && (
                    <span className="chip chip-gold" style={{ marginLeft: 8 }}>
                      You
                    </span>
                  )}
                  {exchange.organizerEmail === p.email && (
                    <span className="chip" style={{ marginLeft: 8 }}>
                      <Crown size={11} /> Organizer
                    </span>
                  )}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <span className={p.wishlistCount > 0 ? 'chip chip-green' : 'chip'}>
                  {p.wishlistCount > 0 ? `🎁 ${p.wishlistCount} wishlist ideas` : 'No wishlist yet'}
                </span>
                {drawn && status && (
                  <span className={status.chip}>
                    {status.emoji} {status.label}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </Section>
  );
}

/* --------------------------------- Wishlist -------------------------------- */
function WishlistTab({ detail, onChanged }: { detail: ExchangeDetail; onChanged: () => void }) {
  const toast = useToast();
  const { me, myWishlist, exchange } = detail;
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  if (!me) return null;

  const add = async () => {
    if (!title.trim()) {
      toast.push('error', 'Add a title for your gift idea.');
      return;
    }
    setSaving(true);
    try {
      await api.addWishlistItem(exchange.id, {
        title: title.trim(),
        url: url.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      setTitle('');
      setUrl('');
      setNotes('');
      toast.push('success', 'Added to your wishlist!');
      onChanged();
    } catch (e) {
      toast.push('error', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <Section
        title="Your profile"
        aside={
          <button className="btn btn-ghost" style={{ height: 36 }} onClick={() => setProfileOpen(true)}>
            Edit
          </button>
        }
      >
        <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 4 }}>{me.displayName}</div>
        <div className="text-muted" style={{ fontSize: 14, whiteSpace: 'pre-wrap' }}>
          {me.preferences ? me.preferences : 'No gift preferences yet — add some to help your Santa!'}
        </div>
      </Section>

      <Section title={`Your wishlist (${myWishlist.length})`}>
        <p style={{ marginTop: 0, color: 'var(--ivory-muted)' }}>
          Add gift ideas and interests. Your Secret Santa sees this list once names are drawn.
        </p>
        {myWishlist.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 20 }}>
            {myWishlist.map((item) => (
              <WishlistRow
                key={item.id}
                item={item}
                onDelete={async () => {
                  try {
                    await api.deleteWishlistItem(exchange.id, item.id);
                    onChanged();
                  } catch (e) {
                    toast.push('error', (e as Error).message);
                  }
                }}
              />
            ))}
          </div>
        )}
        <div className="panel-solid" style={{ padding: 16 }}>
          <Field label="Gift idea">
            <input
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. A cozy wool scarf"
            />
          </Field>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            <Field label="Link (optional)">
              <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
            </Field>
            <Field label="Notes (optional)">
              <input
                className="input"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Size, color, where to find it…"
              />
            </Field>
          </div>
          <button className="btn btn-primary" onClick={add} disabled={saving}>
            {saving ? <Spinner /> : <Plus size={16} />} Add to wishlist
          </button>
        </div>
      </Section>

      <EditProfileModal
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        exchangeId={exchange.id}
        initialName={me.displayName}
        initialPrefs={me.preferences ?? ''}
        onSaved={() => {
          setProfileOpen(false);
          onChanged();
        }}
      />
    </div>
  );
}

function WishlistRow({ item, onDelete }: { item: WishlistItem; onDelete: () => void }) {
  return (
    <div className="panel-solid" style={{ padding: 14, display: 'flex', alignItems: 'center', gap: 12 }}>
      <Gift size={18} style={{ color: 'var(--highlight-gold)', flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 600 }}>{item.title}</div>
        {(item.notes || item.url) && (
          <div className="text-muted" style={{ fontSize: 13, marginTop: 2 }}>
            {item.notes}
            {item.url && (
              <>
                {item.notes ? ' · ' : ''}
                <a href={item.url} target="_blank" rel="noreferrer" style={{ color: 'var(--highlight-gold)' }}>
                  view link
                </a>
              </>
            )}
          </div>
        )}
      </div>
      <button
        className="btn btn-ghost"
        style={{ height: 36, width: 36, padding: 0 }}
        onClick={onDelete}
        aria-label="Remove"
      >
        <Trash2 size={16} />
      </button>
    </div>
  );
}

function EditProfileModal({
  open,
  onClose,
  exchangeId,
  initialName,
  initialPrefs,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  exchangeId: string;
  initialName: string;
  initialPrefs: string;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState(initialName);
  const [prefs, setPrefs] = useState(initialPrefs);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (open) {
      setName(initialName);
      setPrefs(initialPrefs);
    }
  }, [open, initialName, initialPrefs]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Edit your profile"
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            disabled={saving}
            onClick={async () => {
              if (!name.trim()) {
                toast.push('error', 'Please enter your name.');
                return;
              }
              setSaving(true);
              try {
                await api.updateMe(exchangeId, {
                  displayName: name.trim(),
                  preferences: prefs.trim() || undefined,
                });
                toast.push('success', 'Profile updated.');
                onSaved();
              } catch (e) {
                toast.push('error', (e as Error).message);
              } finally {
                setSaving(false);
              }
            }}
          >
            Save
          </button>
        </>
      }
    >
      <Field label="Display name">
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Gift preferences">
        <textarea className="textarea" value={prefs} onChange={(e) => setPrefs(e.target.value)} />
      </Field>
    </Modal>
  );
}

/* -------------------------------- Exclusions ------------------------------- */
function ExclusionsTab({ detail, onChanged }: { detail: ExchangeDetail; onChanged: () => void }) {
  const toast = useToast();
  const { participants, exclusions, exchange } = detail;
  const drawn = exchange.status === 'drawn';
  const [giverId, setGiverId] = useState('');
  const [receiverId, setReceiverId] = useState('');
  const [mutual, setMutual] = useState(true);

  const add = async () => {
    if (!giverId || !receiverId || giverId === receiverId) {
      toast.push('error', 'Pick two different participants.');
      return;
    }
    try {
      await api.addExclusion(exchange.id, { giverId, receiverId, mutual });
      toast.push('success', 'Exclusion added.');
      setGiverId('');
      setReceiverId('');
      onChanged();
    } catch (e) {
      toast.push('error', (e as Error).message);
    }
  };

  return (
    <Section title="Matching exclusions">
      <p style={{ marginTop: 0, color: 'var(--ivory-muted)' }}>
        Stop certain pairings — partners, roommates, or last year's match. A mutual rule prevents gifts in both
        directions.
      </p>

      {drawn ? (
        <div className="toast toast-info" style={{ animation: 'none', marginBottom: 16 }}>
          Names are already drawn. Reset the draw on the Overview tab to change exclusions.
        </div>
      ) : (
        <div className="panel-solid" style={{ padding: 16, marginBottom: 20 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: 12, alignItems: 'end' }}>
            <Field label="This person">
              <select className="input" value={giverId} onChange={(e) => setGiverId(e.target.value)}>
                <option value="">Select…</option>
                {participants.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.displayName}
                  </option>
                ))}
              </select>
            </Field>
            <div style={{ paddingBottom: 10, color: 'var(--highlight-gold)', fontWeight: 700 }}>⇎</div>
            <Field label="Won't gift to">
              <select className="input" value={receiverId} onChange={(e) => setReceiverId(e.target.value)}>
                <option value="">Select…</option>
                {participants.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.displayName}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '4px 0 16px', cursor: 'pointer' }}>
            <input type="checkbox" checked={mutual} onChange={(e) => setMutual(e.target.checked)} />
            <span style={{ fontSize: 14 }}>Make it mutual (neither gifts the other)</span>
          </label>
          <button className="btn btn-primary" onClick={add}>
            <Plus size={16} /> Add exclusion
          </button>
        </div>
      )}

      {exclusions.length === 0 ? (
        <p className="text-muted" style={{ fontSize: 14 }}>
          No exclusions yet — anyone can be matched with anyone.
        </p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {exclusions.map((x) => (
            <div
              key={x.id}
              className="panel-solid"
              style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 12 }}
            >
              <Ban size={16} style={{ color: 'var(--highlight-flame)', flexShrink: 0 }} />
              <span style={{ flex: 1 }}>
                <strong>{x.giverName}</strong> <span className="text-muted">won't gift to</span>{' '}
                <strong>{x.receiverName}</strong>
              </span>
              {!drawn && (
                <button
                  className="btn btn-ghost"
                  style={{ height: 34, width: 34, padding: 0 }}
                  aria-label="Remove exclusion"
                  onClick={async () => {
                    try {
                      await api.deleteExclusion(exchange.id, x.id);
                      onChanged();
                    } catch (e) {
                      toast.push('error', (e as Error).message);
                    }
                  }}
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

/* --------------------------------- My match -------------------------------- */
function MatchTab({ detail, onChanged }: { detail: ExchangeDetail; onChanged: () => void }) {
  const toast = useToast();
  const [revealed, setRevealed] = useState(false);
  const { myAssignment, exchange } = detail;

  if (!myAssignment) {
    return (
      <Section title="Your match">
        <p className="text-muted" style={{ margin: 0 }}>
          You don't have an assignment in this exchange.
        </p>
      </Section>
    );
  }

  const { recipient, recipientWishlist, giftStatus } = myAssignment;

  if (!revealed) {
    return (
      <div
        className="glass glass-xl pop-in"
        style={{ padding: 48, textAlign: 'center', boxShadow: 'var(--shadow-card), var(--glow-gold)' }}
      >
        <div style={{ fontSize: 72, marginBottom: 8 }}>🎁</div>
        <h2 style={{ fontSize: 26, fontWeight: 800, margin: '0 0 8px' }}>Your match is ready</h2>
        <p style={{ color: 'var(--ivory-muted)', maxWidth: 420, margin: '0 auto 24px' }}>
          This is just for your eyes. Reveal who you'll be gifting this year.
        </p>
        <button className="btn btn-gold btn-lg" onClick={() => setRevealed(true)}>
          <Sparkles size={18} /> Reveal my match
        </button>
      </div>
    );
  }

  return (
    <div>
      <div
        className="glass glass-xl pop-in"
        style={{ padding: 32, marginBottom: 24, boxShadow: 'var(--shadow-card), var(--glow-gold)' }}
      >
        <span className="chip chip-gold" style={{ marginBottom: 12 }}>
          <Sparkles size={13} /> You are the Secret Santa for
        </span>
        <h2 style={{ fontSize: 'clamp(28px,4vw,40px)', fontWeight: 800, letterSpacing: '-0.03em', margin: '0 0 8px' }}>
          🎅 {recipient.displayName}
        </h2>
        {recipient.preferences && (
          <div className="panel-solid" style={{ padding: 16, marginTop: 12 }}>
            <div
              className="text-muted"
              style={{
                fontSize: 12,
                fontWeight: 700,
                letterSpacing: '0.06em',
                textTransform: 'uppercase',
                marginBottom: 6,
              }}
            >
              Their gift preferences
            </div>
            <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{recipient.preferences}</div>
          </div>
        )}
      </div>

      <Section title={`${recipient.displayName}'s wishlist`}>
        {recipientWishlist.length === 0 ? (
          <p className="text-muted" style={{ margin: 0 }}>
            No wishlist items yet. Check back later or use the anonymous chat to ask!
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {recipientWishlist.map((item) => (
              <div
                key={item.id}
                className="panel-solid"
                style={{ padding: 14, display: 'flex', gap: 12, alignItems: 'center' }}
              >
                <Gift size={18} style={{ color: 'var(--highlight-gold)', flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{item.title}</div>
                  {(item.notes || item.url) && (
                    <div className="text-muted" style={{ fontSize: 13, marginTop: 2 }}>
                      {item.notes}
                      {item.url && (
                        <>
                          {item.notes ? ' · ' : ''}
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noreferrer"
                            style={{ color: 'var(--highlight-gold)' }}
                          >
                            view link
                          </a>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section title="Your gift progress">
        <p style={{ marginTop: 0, color: 'var(--ivory-muted)' }}>
          Track how your gift is coming along. The group sees your readiness — never who it's for.
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {GIFT_STATUS_ORDER.map((s) => {
            const meta = GIFT_STATUS_META[s];
            const active = giftStatus === s;
            return (
              <button
                key={s}
                className="btn"
                style={{
                  background: active ? 'rgba(232,184,90,0.18)' : 'rgba(255,255,255,0.06)',
                  border: active ? '1px solid var(--color-gold)' : '1px solid var(--panel-border)',
                  color: active ? 'var(--highlight-gold)' : 'var(--ivory)',
                }}
                onClick={async () => {
                  try {
                    await api.setGiftStatus(exchange.id, s);
                    onChanged();
                  } catch (e) {
                    toast.push('error', (e as Error).message);
                  }
                }}
              >
                {meta.emoji} {meta.label}
              </button>
            );
          })}
        </div>
      </Section>
    </div>
  );
}

/* --------------------------------- Messages -------------------------------- */
function MessagesTab({ detail, onChanged }: { detail: ExchangeDetail; onChanged: () => void }) {
  const { threads, exchange } = detail;
  return (
    <div style={{ display: 'grid', gap: 24, gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
      {threads.asGiftee && (
        <MessageThread
          title="Your Secret Santa"
          subtitle="Anonymous — you'll never know who it is 🤫"
          messages={threads.asGiftee.messages}
          outgoing="giftee"
          exchangeId={exchange.id}
          placeholder="Reply to your mystery Santa…"
          onSent={onChanged}
        />
      )}
      {threads.asSanta && (
        <MessageThread
          title={`Chat with ${threads.asSanta.recipientName}`}
          subtitle="They don't know it's you — ask away!"
          messages={threads.asSanta.messages}
          outgoing="santa"
          exchangeId={exchange.id}
          placeholder={`Ask ${threads.asSanta.recipientName} something…`}
          onSent={onChanged}
        />
      )}
    </div>
  );
}

function MessageThread({
  title,
  subtitle,
  messages,
  outgoing,
  exchangeId,
  placeholder,
  onSent,
}: {
  title: string;
  subtitle: string;
  messages: Message[];
  outgoing: 'santa' | 'giftee';
  exchangeId: string;
  placeholder: string;
  onSent: () => void;
}) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  const send = async () => {
    if (!text.trim()) return;
    setSending(true);
    try {
      await api.sendMessage(exchangeId, { role: outgoing, body: text.trim() });
      setText('');
      onSent();
    } catch (e) {
      toast.push('error', (e as Error).message);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="glass" style={{ padding: 20, display: 'flex', flexDirection: 'column' }}>
      <div style={{ marginBottom: 14 }}>
        <h3 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>{title}</h3>
        <div className="text-muted" style={{ fontSize: 13, marginTop: 2 }}>
          {subtitle}
        </div>
      </div>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          minHeight: 180,
          maxHeight: 340,
          overflowY: 'auto',
          padding: 4,
          marginBottom: 14,
        }}
      >
        {messages.length === 0 ? (
          <div className="text-muted" style={{ fontSize: 14, margin: 'auto', textAlign: 'center' }}>
            No messages yet. Say hello! 👋
          </div>
        ) : (
          messages.map((m, i) => {
            const mine = m.sender === outgoing;
            return (
              <div
                key={i}
                style={{
                  alignSelf: mine ? 'flex-end' : 'flex-start',
                  maxWidth: '85%',
                  padding: '9px 13px',
                  borderRadius: mine ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                  background: mine ? 'rgba(255,54,33,0.22)' : 'rgba(255,255,255,0.08)',
                  border: `1px solid ${mine ? 'rgba(255,114,95,0.4)' : 'var(--panel-border)'}`,
                  fontSize: 14,
                  lineHeight: 1.45,
                }}
              >
                {m.body}
              </div>
            );
          })
        )}
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          className="input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={placeholder}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void send();
          }}
        />
        <button className="btn btn-primary" style={{ flexShrink: 0 }} onClick={send} disabled={sending}>
          {sending ? <Spinner /> : <Send size={16} />}
        </button>
      </div>
    </div>
  );
}
