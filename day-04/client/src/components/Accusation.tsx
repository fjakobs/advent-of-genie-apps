import { useState } from 'react';
import { accuse, type AccusationResult, type PublicGame } from '../lib/game';
import { Portrait } from './Portrait';
import { GButton } from './ui';

export function Accusation({
  game,
  primeSuspectId,
  onCancel,
  onResult,
}: {
  game: PublicGame;
  primeSuspectId: string | null;
  onCancel: () => void;
  onResult: (r: AccusationResult) => void;
}) {
  const [selected, setSelected] = useState<string | null>(primeSuspectId);
  const [reasoning, setReasoning] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!selected || loading) return;
    setError(null);
    setLoading(true);
    try {
      const result = await accuse(game.gameId, selected, reasoning);
      onResult(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The jury could not reach a verdict.');
      setLoading(false);
    }
  };

  return (
    <div className="flex max-h-[90vh] flex-col">
      <div className="border-b border-white/10 p-5">
        <h2 id="accuse-title" className="text-[24px] font-extrabold text-[#FFF8EB]">
          Name the cookie thief
        </h2>
        <p className="mt-1 text-[13px] text-[#9fb3b3]">
          Choose your culprit and lay out your reasoning. Make it count, detective.
        </p>
      </div>

      <div className="scroll-dark flex-1 overflow-y-auto p-5">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {game.suspects.map((s) => {
            const isSel = selected === s.id;
            return (
              <button
                key={s.id}
                onClick={() => setSelected(s.id)}
                aria-pressed={isSel}
                className={`focusable flex flex-col items-center gap-1.5 rounded-[12px] border-2 p-3 transition-all ${
                  isSel
                    ? 'border-[#C92C1B] bg-[rgba(201,44,27,0.14)]'
                    : 'border-white/10 bg-white/5 hover:border-white/25'
                }`}
              >
                <Portrait id={s.id} size={56} />
                <span className="text-[13px] font-bold text-[#FFF8EB]">{s.name}</span>
                <span className="text-center text-[10px] leading-tight text-[#9fb3b3]">{s.role}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-5">
          <label htmlFor="reasoning" className="mb-1 block text-[12px] font-semibold uppercase tracking-wide text-[#7f9393]">
            Your case
          </label>
          <textarea
            id="reasoning"
            value={reasoning}
            onChange={(e) => setReasoning(e.target.value)}
            rows={4}
            placeholder="Lay out the evidence: what did you find, who contradicted themselves, and why does it point to your suspect?"
            className="focusable w-full resize-y rounded-[10px] border border-white/15 bg-[#0d2228] px-3 py-2.5 text-[14px] text-[#FFF8EB] placeholder:text-[#6f8585]"
          />
        </div>

        {error && (
          <div className="mt-3 rounded-[10px] border border-[rgba(255,114,95,0.4)] bg-[rgba(255,114,95,0.12)] p-3 text-[13px] text-[#ffb3a8]">
            {error}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-white/10 p-4">
        <GButton variant="ghost" onClick={onCancel} disabled={loading}>
          Keep investigating
        </GButton>
        <GButton variant="primary" onClick={() => void submit()} disabled={!selected || loading}>
          {loading ? 'The jury deliberates…' : 'Make the accusation'}
        </GButton>
      </div>
    </div>
  );
}
