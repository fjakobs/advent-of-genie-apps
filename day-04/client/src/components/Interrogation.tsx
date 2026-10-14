import { useEffect, useRef, useState } from 'react';
import { interrogate, SUSPECT_THEMES, type ChatTurn, type PublicSuspect } from '../lib/game';
import { Portrait } from './Portrait';
import { Markdown } from './Markdown';
import { GButton, Pill } from './ui';

const STARTERS = [
  'Where were you when the cookies vanished?',
  'Do you have a sweet tooth?',
  'Who do you think stole the cookies?',
  'What were you doing by the cooling rack?',
];

export function Interrogation({
  gameId,
  suspect,
  chat,
  onUpdateChat,
  onClose,
}: {
  gameId: string;
  suspect: PublicSuspect;
  chat: ChatTurn[];
  onUpdateChat: (turns: ChatTurn[]) => void;
  onClose?: () => void;
}) {
  const theme = SUSPECT_THEMES[suspect.id];
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [chat, loading]);

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || loading) return;
    setError(null);
    setInput('');
    const next: ChatTurn[] = [...chat, { role: 'user', content: question }];
    onUpdateChat(next);
    setLoading(true);
    try {
      const { reply } = await interrogate(gameId, suspect.id, next);
      onUpdateChat([...next, { role: 'assistant', content: reply }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The suspect went quiet.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div
        className="flex items-center gap-3 border-b border-white/10 p-4"
        style={{ background: `linear-gradient(135deg, ${theme.bg}, transparent)` }}
      >
        <Portrait id={suspect.id} size={56} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-[18px] font-bold text-[#FFF8EB]">{suspect.name}</h3>
            <Pill tone="neutral">{theme.tagline}</Pill>
          </div>
          <p className="truncate text-[12px] text-[#9fb3b3]">{suspect.role}</p>
        </div>
        {onClose && (
          <button
            onClick={onClose}
            aria-label="Close interrogation"
            className="focusable flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[16px] text-[#9fb3b3] hover:bg-white/10 hover:text-white"
          >
            ✕
          </button>
        )}
      </div>

      {/* Messages */}
      <div ref={listRef} className="scroll-dark flex-1 space-y-3 overflow-y-auto p-4" style={{ minHeight: 280 }}>
        <div className="rounded-[10px] border border-white/10 bg-white/5 p-3 text-[13px] text-[#c7d2d2]">
          <span className="font-semibold text-[#FFE3A2]">Alibi:</span> {suspect.publicAlibi}
        </div>

        {chat.length === 0 && !loading && (
          <div className="pt-2">
            <p className="mb-2 text-[12px] uppercase tracking-wide text-[#7f9393]">Try asking…</p>
            <div className="flex flex-wrap gap-2">
              {STARTERS.map((s) => (
                <button
                  key={s}
                  onClick={() => void send(s)}
                  className="focusable rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-left text-[12px] text-[#d8e4e4] transition-colors hover:bg-white/10"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {chat.map((turn, i) =>
          turn.role === 'user' ? (
            <div key={i} className="flex justify-end">
              <div className="max-w-[80%] rounded-[12px] rounded-br-sm bg-[#245D80] px-3.5 py-2 text-[14px] text-white">
                {turn.content}
              </div>
            </div>
          ) : (
            <div key={i} className="flex items-end gap-2">
              <div className="shrink-0">
                <Portrait id={suspect.id} size={30} />
              </div>
              <div
                className="max-w-[80%] rounded-[12px] rounded-bl-sm px-3.5 py-2 text-[14px] leading-relaxed text-[#1a1410]"
                style={{ background: 'linear-gradient(135deg,#FFF4D8,#F2E6C4)' }}
              >
                <Markdown text={turn.content} />
              </div>
            </div>
          ),
        )}

        {loading && (
          <div className="flex items-end gap-2">
            <div className="shrink-0">
              <Portrait id={suspect.id} size={30} />
            </div>
            <div className="flex gap-1 rounded-[12px] rounded-bl-sm bg-[#FFF4D8] px-4 py-3">
              {[0, 1, 2].map((d) => (
                <span
                  key={d}
                  className="h-2 w-2 rounded-full bg-[#8b5d14]"
                  style={{ animation: `dot-bounce 1.2s ${d * 0.15}s infinite ease-in-out` }}
                />
              ))}
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-[10px] border border-[rgba(255,114,95,0.4)] bg-[rgba(255,114,95,0.12)] p-3 text-[13px] text-[#ffb3a8]">
            {error}
          </div>
        )}
      </div>

      {/* Input */}
      <form
        className="flex items-end gap-2 border-t border-white/10 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send(input);
        }}
      >
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send(input);
            }
          }}
          rows={1}
          placeholder={`Question ${suspect.name}…`}
          aria-label={`Question ${suspect.name}`}
          className="focusable max-h-28 min-h-[44px] flex-1 resize-none rounded-[10px] border border-white/15 bg-[#0d2228] px-3 py-2.5 text-[14px] text-[#FFF8EB] placeholder:text-[#6f8585]"
        />
        <GButton type="submit" variant="gold" disabled={loading || !input.trim()}>
          Ask
        </GButton>
      </form>
    </div>
  );
}
