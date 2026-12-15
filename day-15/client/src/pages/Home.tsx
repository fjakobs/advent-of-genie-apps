import { useNavigate } from 'react-router';
import { SlideBackdrop } from '../components/SlideBackdrop';
import { SLIDES } from '../deck';

export function Home() {
  const navigate = useNavigate();
  return (
    <div className="relative flex-1">
      <SlideBackdrop image={SLIDES[0].image} accent="#E8B85A">
        <div className="mx-auto flex h-full max-w-[1200px] flex-col justify-center px-6 py-10 sm:px-8">
          <p
            className="mb-4 text-[12px] font-bold uppercase tracking-[0.14em]"
            style={{ color: '#FFCC73' }}
          >
            Advent of Genie Apps · Day 15 · Live Keynote
          </p>
          <h1
            className="max-w-3xl text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl md:text-6xl"
            style={{ color: '#FFF8EB' }}
          >
            Santa's Keynote:{' '}
            <span style={{ color: '#FF725F' }}>Reindeer</span> vs.{' '}
            <span style={{ color: '#5AA7D8' }}>Electric Drones</span>
          </h1>
          <p className="mt-5 max-w-2xl text-base text-white/75 md:text-lg">
            A live, multiplayer Christmas keynote. The presenter runs the show on the big screen —
            the audience becomes Santa's board of directors and votes live from their phones to
            decide the future of Christmas delivery.
          </p>

          <div className="mt-10 flex flex-col gap-4 sm:flex-row">
            <button
              onClick={() => void navigate('/present')}
              className="group inline-flex items-center justify-center gap-3 rounded-xl px-7 text-base font-semibold text-white transition-transform hover:scale-[1.02] active:scale-100"
              style={{ height: 56, background: '#FF3621', color: '#0B2026', boxShadow: 'var(--glow-gold)' }}
            >
              <span aria-hidden className="text-xl">
                🎬
              </span>
              Start presenting
            </button>
            <button
              onClick={() => void navigate('/join')}
              className="inline-flex items-center justify-center gap-3 rounded-xl border px-7 text-base font-semibold transition-colors hover:bg-white/10"
              style={{ height: 56, borderColor: 'rgba(255,255,255,0.3)', color: '#FFF8EB' }}
            >
              <span aria-hidden className="text-xl">
                📱
              </span>
              Join a session
            </button>
          </div>

          <div className="mt-12 grid max-w-2xl grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              { icon: '🗳️', title: '4 live polls', note: 'Votes sync in real time' },
              { icon: '📲', title: 'No login', note: 'Scan a QR to join' },
              { icon: '🎉', title: 'Live reveal', note: 'The board decides the ending' },
            ].map((f) => (
              <div key={f.title} className="glass-panel rounded-xl p-4">
                <div className="text-2xl">{f.icon}</div>
                <div className="mt-1 font-semibold text-white">{f.title}</div>
                <div className="text-sm text-white/60">{f.note}</div>
              </div>
            ))}
          </div>
        </div>
      </SlideBackdrop>
    </div>
  );
}
