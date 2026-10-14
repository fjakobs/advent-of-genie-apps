import { useCallback, useMemo, useState } from 'react';
import { Header } from './components/Header';
import { Snow } from './components/Snow';
import { StartScreen } from './components/StartScreen';
import { CrimeScene } from './components/CrimeScene';
import { EvidenceBoard } from './components/EvidenceBoard';
import { Accusation } from './components/Accusation';
import { Reveal } from './components/Reveal';
import { GButton, Modal } from './components/ui';
import { startNewGame, type AccusationResult, type ChatTurn, type PublicGame } from './lib/game';

type Phase = 'start' | 'investigate' | 'reveal';
type View = 'scene' | 'evidence';

export default function App() {
  const [phase, setPhase] = useState<Phase>('start');
  const [game, setGame] = useState<PublicGame | null>(null);
  const [loadingNew, setLoadingNew] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const [view, setView] = useState<View>('scene');
  const [searched, setSearched] = useState<Set<string>>(new Set());
  const [discovered, setDiscovered] = useState<Set<string>>(new Set());
  const [chats, setChats] = useState<Record<string, ChatTurn[]>>({});
  const [primeSuspectId, setPrimeSuspectId] = useState<string | null>(null);
  const [notes, setNotes] = useState('');

  const [activeSuspect, setActiveSuspect] = useState<string | null>(null);
  const [accuseOpen, setAccuseOpen] = useState(false);
  const [result, setResult] = useState<AccusationResult | null>(null);

  const questionedIds = useMemo(
    () => new Set(Object.entries(chats).filter(([, t]) => t.some((x) => x.role === 'user')).map(([id]) => id)),
    [chats],
  );

  const handleStart = useCallback(async () => {
    setLoadingNew(true);
    setStartError(null);
    try {
      const g = await startNewGame();
      setGame(g);
      setSearched(new Set());
      setDiscovered(new Set());
      setChats({});
      setPrimeSuspectId(null);
      setNotes('');
      setResult(null);
      setView('scene');
      setPhase('investigate');
    } catch (e) {
      setStartError(e instanceof Error ? e.message : 'Could not start a new mystery.');
    } finally {
      setLoadingNew(false);
    }
  }, []);

  const onSearch = useCallback(
    (locationId: string) => {
      if (!game) return;
      setSearched((prev) => new Set(prev).add(locationId));
      const clueIds = (game.cluesByLocation[locationId] ?? []).map((c) => c.id);
      setDiscovered((prev) => {
        const next = new Set(prev);
        for (const id of clueIds) next.add(id);
        return next;
      });
    },
    [game],
  );

  const updateChat = useCallback((suspectId: string, turns: ChatTurn[]) => {
    setChats((prev) => ({ ...prev, [suspectId]: turns }));
  }, []);

  const playAgain = useCallback(() => {
    setPhase('start');
    setResult(null);
    void handleStart();
  }, [handleStart]);

  return (
    <div className="wonder-bg relative flex min-h-screen flex-col">
      <Snow count={phase === 'start' ? 44 : 26} />
      <div className="stage-vignette" aria-hidden />
      <Header />

      <main className="relative z-10 flex-1">
        {phase === 'start' && (
          <StartScreen onStart={() => void handleStart()} loading={loadingNew} error={startError} />
        )}

        {phase === 'investigate' && game && (
          <InvestigateView
            game={game}
            view={view}
            setView={setView}
            searched={searched}
            discovered={discovered}
            chats={chats}
            questionedIds={questionedIds}
            primeSuspectId={primeSuspectId}
            setPrimeSuspectId={setPrimeSuspectId}
            notes={notes}
            setNotes={setNotes}
            onSearch={onSearch}
            activeSuspect={activeSuspect}
            onSelectSuspect={setActiveSuspect}
            onUpdateChat={updateChat}
            onAccuse={() => setAccuseOpen(true)}
            reviewing={!!result}
            onBackToReveal={() => setPhase('reveal')}
          />
        )}

        {phase === 'reveal' && result && (
          <Reveal result={result} onPlayAgain={playAgain} onReview={() => setPhase('investigate')} />
        )}
      </main>

      <footer className="relative z-10 border-t border-white/10 px-4 py-4 text-center text-[12px] text-[#7f9393]">
        Advent of Genie Apps · Built with Databricks
      </footer>

      {/* Accusation modal */}
      <Modal open={accuseOpen} onClose={() => setAccuseOpen(false)} labelledBy="accuse-title" size="md">
        {game && (
          <Accusation
            game={game}
            primeSuspectId={primeSuspectId}
            onCancel={() => setAccuseOpen(false)}
            onResult={(r) => {
              setResult(r);
              setAccuseOpen(false);
              setPhase('reveal');
            }}
          />
        )}
      </Modal>
    </div>
  );
}

function InvestigateView({
  game,
  view,
  setView,
  searched,
  discovered,
  chats,
  questionedIds,
  primeSuspectId,
  setPrimeSuspectId,
  notes,
  setNotes,
  onSearch,
  activeSuspect,
  onSelectSuspect,
  onUpdateChat,
  onAccuse,
  reviewing,
  onBackToReveal,
}: {
  game: PublicGame;
  view: View;
  setView: (v: View) => void;
  searched: Set<string>;
  discovered: Set<string>;
  chats: Record<string, ChatTurn[]>;
  questionedIds: Set<string>;
  primeSuspectId: string | null;
  setPrimeSuspectId: (id: string | null) => void;
  notes: string;
  setNotes: (v: string) => void;
  onSearch: (id: string) => void;
  activeSuspect: string | null;
  onSelectSuspect: (id: string | null) => void;
  onUpdateChat: (suspectId: string, turns: ChatTurn[]) => void;
  onAccuse: () => void;
  reviewing: boolean;
  onBackToReveal: () => void;
}) {
  const tabs: { id: View; label: string; icon: string }[] = [
    { id: 'scene', label: 'Investigate', icon: '🔦' },
    { id: 'evidence', label: 'Case Board', icon: '📌' },
  ];

  const totalSpots = game.locations.length;
  const totalSuspects = game.suspects.length;
  const progress = Math.round(
    ((searched.size + questionedIds.size) / (totalSpots + totalSuspects)) * 100,
  );
  const rank =
    progress >= 100
      ? 'Master Sleuth'
      : progress >= 70
        ? 'Ace Detective'
        : progress >= 45
          ? 'Investigator'
          : progress >= 20
            ? 'Sleuth'
            : 'Rookie Detective';

  const stats = [
    { icon: '🧩', value: String(discovered.size), label: 'Clues' },
    { icon: '🔎', value: `${searched.size}/${totalSpots}`, label: 'Searched' },
    { icon: '🗣️', value: `${questionedIds.size}/${totalSuspects}`, label: 'Grilled' },
  ];

  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 py-6 sm:px-8">
      {/* Case-file HUD */}
      <div className="dossier anim-rise relative mb-5 overflow-hidden p-5 sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap items-center gap-2 font-mono text-[11px] uppercase tracking-[0.22em] text-[#9fb3b3]">
              <span className="text-[#E8B85A]">▚</span> Case File № 004 · Classified
              <span className="stamp rotate-[-5deg] whitespace-nowrap text-[#ff8a7a]">● Case Open</span>
            </div>
            <h1 className="text-[26px] font-extrabold leading-[1.08] tracking-[-0.02em] text-[#FFF8EB] sm:text-[34px]">
              {game.title}
            </h1>
            <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-[#c7d2d2]">{game.intro}</p>
          </div>
          <div className="flex shrink-0 flex-col gap-3 lg:items-end">
            <div className="flex gap-2">
              {stats.map((s) => (
                <div
                  key={s.label}
                  className="flex min-w-[70px] flex-col items-center rounded-[12px] border border-white/12 bg-black/25 px-3 py-2"
                >
                  <span className="text-[15px] leading-none" aria-hidden>
                    {s.icon}
                  </span>
                  <span className="font-mono text-[18px] font-bold leading-snug text-[#FFE3A2]">{s.value}</span>
                  <span className="text-[10px] uppercase tracking-wide text-[#8ba0a0]">{s.label}</span>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              {reviewing && (
                <GButton variant="ghost" onClick={onBackToReveal}>
                  Back to verdict
                </GButton>
              )}
              <GButton
                variant="primary"
                onClick={onAccuse}
                className="shadow-[0_0_26px_rgba(201,44,27,0.45)]"
              >
                ⚖️ Make an accusation
              </GButton>
            </div>
          </div>
        </div>
        {/* Investigation progress meter */}
        <div className="mt-5">
          <div className="mb-1.5 flex items-center justify-between font-mono text-[11px] uppercase tracking-[0.14em]">
            <span className="text-[#8ba0a0]">Investigation progress</span>
            <span className="text-[#FFE3A2]">
              {rank} · {progress}%
            </span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-black/35">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{ width: `${progress}%`, background: 'linear-gradient(90deg,#176B53,#E8B85A,#FFD27F)' }}
            />
          </div>
        </div>
      </div>

      {/* Mode switcher — console tabs */}
      <div className="mb-5 grid grid-cols-3 gap-2 sm:inline-grid sm:grid-flow-col sm:auto-cols-max">
        {tabs.map((t) => {
          const active = view === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setView(t.id)}
              aria-pressed={active}
              className={`focusable flex flex-col items-center justify-center gap-1 rounded-[12px] border px-5 py-3 transition-all duration-150 sm:flex-row sm:gap-2 ${
                active
                  ? '-translate-y-0.5 border-[#FFD27F] bg-[#E8B85A] text-[#0B2026] shadow-[0_8px_22px_rgba(232,184,90,0.35)]'
                  : 'border-white/12 bg-white/5 text-[#c7d2d2] hover:border-white/25 hover:bg-white/10'
              }`}
            >
              <span className="text-[18px] leading-none" aria-hidden>
                {t.icon}
              </span>
              <span className="text-[13px] font-bold uppercase tracking-wide">{t.label}</span>
            </button>
          );
        })}
      </div>

      {view === 'scene' && (
        <CrimeScene
          locations={game.locations}
          cluesByLocation={game.cluesByLocation}
          searched={searched}
          onSearch={onSearch}
          suspects={game.suspects}
          chats={chats}
          activeSuspect={activeSuspect}
          onSelectSuspect={onSelectSuspect}
          onUpdateChat={onUpdateChat}
          gameId={game.gameId}
          primeSuspectId={primeSuspectId}
        />
      )}

      {view === 'evidence' && (
        <EvidenceBoard
          game={game}
          discoveredClueIds={discovered}
          questionedIds={questionedIds}
          primeSuspectId={primeSuspectId}
          onSetPrime={setPrimeSuspectId}
          notes={notes}
          onNotes={setNotes}
        />
      )}
    </div>
  );
}
