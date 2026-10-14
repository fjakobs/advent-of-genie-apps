import { useCallback, useMemo, useState } from 'react';
import { Header } from './components/Header';
import { Snow } from './components/Snow';
import { StartScreen } from './components/StartScreen';
import { CrimeScene } from './components/CrimeScene';
import { Interrogation } from './components/Interrogation';
import { EvidenceBoard } from './components/EvidenceBoard';
import { Accusation } from './components/Accusation';
import { Reveal } from './components/Reveal';
import { GButton, Modal, Pill } from './components/ui';
import { Portrait } from './components/Portrait';
import { startNewGame, type AccusationResult, type ChatTurn, type PublicGame } from './lib/game';

type Phase = 'start' | 'investigate' | 'reveal';
type View = 'scene' | 'suspects' | 'evidence';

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

  const activeSuspectObj = game?.suspects.find((s) => s.id === activeSuspect) ?? null;

  return (
    <div className="wonder-bg relative flex min-h-screen flex-col">
      <Snow count={phase === 'start' ? 44 : 26} />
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
            onInterrogate={setActiveSuspect}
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

      {/* Interrogation modal */}
      <Modal open={!!activeSuspectObj} onClose={() => setActiveSuspect(null)} size="md">
        {activeSuspectObj && game && (
          <Interrogation
            gameId={game.gameId}
            suspect={activeSuspectObj}
            chat={chats[activeSuspectObj.id] ?? []}
            onUpdateChat={(turns) => updateChat(activeSuspectObj.id, turns)}
          />
        )}
      </Modal>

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
  onInterrogate,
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
  onInterrogate: (id: string) => void;
  onAccuse: () => void;
  reviewing: boolean;
  onBackToReveal: () => void;
}) {
  const tabs: { id: View; label: string; icon: string }[] = [
    { id: 'scene', label: 'Crime Scene', icon: '🗺️' },
    { id: 'suspects', label: 'Suspects', icon: '🕵️' },
    { id: 'evidence', label: 'Evidence', icon: '📋' },
  ];

  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 py-6 sm:px-8">
      {/* Case banner */}
      <div className="anim-rise mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <Pill tone="gold">Case file · open</Pill>
          <h1 className="mt-2 text-[28px] font-extrabold leading-tight tracking-[-0.02em] text-[#FFF8EB] sm:text-[34px]">
            {game.title}
          </h1>
          <p className="mt-1 max-w-2xl text-[14px] leading-relaxed text-[#c7d2d2]">{game.intro}</p>
        </div>
        <div className="flex shrink-0 flex-col items-start gap-2 lg:items-end">
          <div className="flex flex-wrap gap-2">
            <Pill tone="neutral">🧩 {discovered.size} clues</Pill>
            <Pill tone="neutral">🗺️ {searched.size}/6 spots</Pill>
            <Pill tone="neutral">💬 {questionedIds.size}/5 grilled</Pill>
          </div>
          <div className="flex gap-2">
            {reviewing && (
              <GButton variant="ghost" onClick={onBackToReveal}>
                Back to verdict
              </GButton>
            )}
            <GButton variant="primary" onClick={onAccuse}>
              ⚖️ Make an accusation
            </GButton>
          </div>
        </div>
      </div>

      {/* Sub navigation */}
      <div className="mb-5 inline-flex rounded-[12px] border border-white/12 bg-white/5 p-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setView(t.id)}
            aria-pressed={view === t.id}
            className={`focusable whitespace-nowrap rounded-[9px] px-3.5 py-2 text-[13px] font-semibold transition-colors sm:px-4 ${
              view === t.id ? 'bg-[#E8B85A] text-[#0B2026]' : 'text-[#c7d2d2] hover:bg-white/8'
            }`}
          >
            <span className="mr-1.5" aria-hidden>
              {t.icon}
            </span>
            {t.label}
          </button>
        ))}
      </div>

      {view === 'scene' && (
        <CrimeScene
          locations={game.locations}
          cluesByLocation={game.cluesByLocation}
          searched={searched}
          onSearch={onSearch}
        />
      )}

      {view === 'suspects' && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {game.suspects.map((s) => {
            const turns = chats[s.id] ?? [];
            const asked = turns.filter((t) => t.role === 'user').length;
            return (
              <div key={s.id} className="glass anim-rise flex flex-col p-5">
                <div className="flex items-center gap-3">
                  <Portrait id={s.id} size={64} />
                  <div className="min-w-0">
                    <h3 className="truncate text-[18px] font-bold text-[#FFF8EB]">{s.name}</h3>
                    <p className="text-[12px] leading-tight text-[#9fb3b3]">{s.role}</p>
                    {primeSuspectId === s.id && (
                      <span className="mt-1 inline-block">
                        <Pill tone="gold">⭐ Prime suspect</Pill>
                      </span>
                    )}
                  </div>
                </div>
                <p className="mt-3 flex-1 text-[13px] leading-relaxed text-[#c7d2d2]">{s.personality}</p>
                <div className="mt-3 rounded-[10px] border border-white/10 bg-white/5 p-2.5 text-[12.5px] text-[#b9c6c6]">
                  <span className="font-semibold text-[#FFE3A2]">Alibi:</span> {s.publicAlibi}
                </div>
                <div className="mt-3 flex items-center justify-between">
                  {asked > 0 ? (
                    <Pill tone="green">{asked} question{asked === 1 ? '' : 's'} asked</Pill>
                  ) : (
                    <span className="text-[12px] text-[#7f9393]">Not yet questioned</span>
                  )}
                  <GButton variant="secondary" onClick={() => onInterrogate(s.id)}>
                    Interrogate
                  </GButton>
                </div>
              </div>
            );
          })}
        </div>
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
