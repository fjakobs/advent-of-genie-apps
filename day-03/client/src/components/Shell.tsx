import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Wand2 } from 'lucide-react';
import { api } from '../lib/api';
import { DatabricksMark, Snow, Spinner, useToast } from './ui';

export function Shell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  return (
    <div style={{ position: 'relative', minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Snow />
      {/* Global collection header — identical across all 24 Advent of Genie apps */}
      <header className="ao-header">
        <div className="ao-header__inner">
          <div className="ao-header__identity">
            <DatabricksMark size={32} />
            <div className="ao-header__divider" />
            <button
              onClick={() => navigate('/')}
              className="ao-header__collection"
              style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
            >
              Advent of Genie Apps
            </button>
          </div>
          <div className="ao-header__app-title">· Secret Santa Organizer</div>
          <div className="ao-header__day">DAY 03 / 24</div>
        </div>
      </header>

      <main
        style={{
          position: 'relative',
          zIndex: 2,
          flex: 1,
          width: '100%',
          maxWidth: 1200,
          margin: '0 auto',
          padding: '40px 32px 64px',
        }}
      >
        {children}
      </main>

      <footer
        style={{
          position: 'relative',
          zIndex: 2,
          textAlign: 'center',
          padding: '24px 16px 32px',
          color: 'var(--ivory-muted)',
          fontSize: 13,
        }}
      >
        Advent of Genie Apps · Built with Databricks
      </footer>

      <SecretSeedButton />
    </div>
  );
}

/**
 * Discreet "load demo data" button for recording a walkthrough. Low-profile by
 * design — seeds a fully-drawn sample exchange and jumps straight to it.
 */
function SecretSeedButton() {
  const navigate = useNavigate();
  const toast = useToast();
  const [loading, setLoading] = useState(false);

  const seed = async () => {
    setLoading(true);
    try {
      const { id } = await api.seedSample();
      toast.push('success', 'Sample exchange ready — happy recording! 🎬');
      void navigate(`/e/${id}`);
    } catch (e) {
      toast.push('error', (e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      onClick={seed}
      disabled={loading}
      title="Load sample demo data"
      aria-label="Load sample demo data"
      style={{
        position: 'fixed',
        right: 20,
        bottom: 20,
        zIndex: 60,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 8,
        height: 40,
        padding: '0 16px',
        borderRadius: 999,
        border: '1px dashed rgba(232, 184, 90, 0.65)',
        background: 'rgba(232, 184, 90, 0.14)',
        backdropFilter: 'blur(8px)',
        boxShadow: '0 6px 20px rgba(0,0,0,0.35)',
        color: '#ffe3a2',
        fontSize: 13,
        fontWeight: 700,
        cursor: loading ? 'default' : 'pointer',
        transition: 'transform 160ms ease, background 160ms ease',
      }}
      onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(232, 184, 90, 0.24)')}
      onMouseLeave={(e) => (e.currentTarget.style.background = 'rgba(232, 184, 90, 0.14)')}
    >
      {loading ? <Spinner size={15} /> : <Wand2 size={15} />}
      {loading ? 'Seeding…' : 'Load demo data'}
    </button>
  );
}
