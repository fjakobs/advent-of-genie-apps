import type { PublicGame } from '../lib/game';
import { Portrait } from './Portrait';
import { Pill } from './ui';

export function EvidenceBoard({
  game,
  discoveredClueIds,
  questionedIds,
  primeSuspectId,
  onSetPrime,
  notes,
  onNotes,
}: {
  game: PublicGame;
  discoveredClueIds: Set<string>;
  questionedIds: Set<string>;
  primeSuspectId: string | null;
  onSetPrime: (id: string | null) => void;
  notes: string;
  onNotes: (v: string) => void;
}) {
  const locName = (id: string) => game.locations.find((l) => l.id === id)?.name ?? id;
  const clues = Object.values(game.cluesByLocation)
    .flat()
    .filter((c) => discoveredClueIds.has(c.id));

  return (
    <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
      {/* Collected clues */}
      <div className="glass p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-[20px] font-bold text-[#FFF8EB]">Evidence collected</h3>
          <Pill tone="gold">{clues.length} clues</Pill>
        </div>
        <div className="gold-divider mb-4" />
        {clues.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-[12px] border border-dashed border-white/15 py-12 text-center">
            <div className="mb-2 text-3xl">📌</div>
            <p className="max-w-xs text-[14px] text-[#9fb3b3]">
              No evidence pinned yet. Head to the <span className="font-semibold text-[#FFE3A2]">Crime Scene</span> and
              search the workshop to collect clues.
            </p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {clues.map((clue, i) => (
              <div
                key={clue.id}
                className="relative rounded-[10px] p-3 text-[#241c12] shadow-md"
                style={{
                  background: 'linear-gradient(135deg,#FFF7E2,#F3E6C0)',
                  transform: `rotate(${(i % 2 === 0 ? -1 : 1) * (1 + (i % 3))}deg)`,
                }}
              >
                <span
                  className="absolute -top-2 left-1/2 h-3 w-3 -translate-x-1/2 rounded-full"
                  style={{ background: '#C92C1B', boxShadow: '0 1px 3px rgba(0,0,0,0.4)' }}
                  aria-hidden
                />
                <div className="mb-1 text-[13px] font-extrabold text-[#7a2531]">{clue.title}</div>
                <p className="mb-2 text-[12.5px] leading-snug">{clue.text}</p>
                <span className="text-[10px] font-bold uppercase tracking-wide text-[#8b5d14]">
                  📍 {locName(clue.locationId)}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Notepad */}
        <div className="mt-5">
          <label className="mb-1 block text-[12px] font-semibold uppercase tracking-wide text-[#7f9393]">
            Detective&apos;s notebook
          </label>
          <textarea
            value={notes}
            onChange={(e) => onNotes(e.target.value)}
            rows={3}
            placeholder="Jot down your theories, contradictions, and gut feelings…"
            className="focusable w-full resize-y rounded-[10px] border border-white/15 bg-[#0d2228] px-3 py-2.5 text-[14px] text-[#FFF8EB] placeholder:text-[#6f8585]"
          />
        </div>
      </div>

      {/* Suspects / connect */}
      <div className="glass p-5">
        <h3 className="mb-1 text-[20px] font-bold text-[#FFF8EB]">The suspects</h3>
        <p className="mb-3 text-[12px] text-[#9fb3b3]">Flag your prime suspect as the evidence builds.</p>
        <div className="gold-divider mb-4" />
        <div className="space-y-2.5">
          {game.suspects.map((s) => {
            const isPrime = primeSuspectId === s.id;
            return (
              <div
                key={s.id}
                className={`flex items-center gap-3 rounded-[12px] border p-2.5 transition-colors ${
                  isPrime
                    ? 'border-[#E8B85A] bg-[rgba(232,184,90,0.12)]'
                    : 'border-white/10 bg-white/5'
                }`}
              >
                <Portrait id={s.id} size={44} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[14px] font-bold text-[#FFF8EB]">{s.name}</span>
                    {questionedIds.has(s.id) && <Pill tone="green">questioned</Pill>}
                  </div>
                  <span className="truncate text-[11px] text-[#9fb3b3]">{s.role}</span>
                </div>
                <button
                  onClick={() => onSetPrime(isPrime ? null : s.id)}
                  aria-pressed={isPrime}
                  aria-label={isPrime ? `Unflag ${s.name}` : `Flag ${s.name} as prime suspect`}
                  className={`focusable flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-all ${
                    isPrime
                      ? 'border-[#E8B85A] bg-[#E8B85A] text-[#0B2026]'
                      : 'border-white/25 text-[#9fb3b3] hover:border-[#E8B85A] hover:text-[#FFE3A2]'
                  }`}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill={isPrime ? 'currentColor' : 'none'} aria-hidden>
                    <path
                      d="M12 3l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.8 6.2 21l1.1-6.5L2.6 9.8l6.5-.9L12 3z"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
