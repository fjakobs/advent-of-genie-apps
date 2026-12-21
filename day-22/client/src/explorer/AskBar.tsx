import { useState } from 'react';
import { ArrowUp, Loader2 } from 'lucide-react';

const SUGGESTIONS = [
  'How did Saint Nicholas become Santa Claus?',
  'Why do some traditions involve frightening creatures?',
  'Which customs come from winter solstice celebrations?',
  'What do gift-bringers have in common across Europe?',
];

interface Props {
  busy: boolean;
  hasThread: boolean;
  onAsk: (q: string) => void;
}

export function AskBar({ busy, hasThread, onAsk }: Props) {
  const [value, setValue] = useState('');
  const submit = (q: string) => {
    const text = q.trim();
    if (text.length < 3 || busy) return;
    onAsk(text);
    setValue('');
  };
  return (
    <div className="pointer-events-auto w-full">
      {!hasThread && (
        <div className="mb-2.5 flex flex-wrap justify-center gap-2" aria-label="Example questions">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => submit(s)}
              className="glass rounded-full px-3 py-1.5 text-[12.5px] text-starlight-muted transition hover:border-gold hover:text-starlight"
            >
              {s}
            </button>
          ))}
        </div>
      )}
      <form
        className="ask-bar glass flex items-center gap-2 rounded-2xl p-1.5 pl-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit(value);
        }}
      >
        <label htmlFor="ask-input" className="sr-only">
          Ask a question about Christmas folklore
        </label>
        <input
          id="ask-input"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={500}
          autoComplete="off"
          placeholder={hasThread ? 'Ask a follow-up…' : 'Ask the universe about any tradition, figure or origin…'}
          className="min-w-0 flex-1 bg-transparent py-2.5 text-[15.5px] text-starlight placeholder:text-starlight-muted focus:outline-none"
        />
        <button
          type="submit"
          disabled={busy || value.trim().length < 3}
          className="ask-submit inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl px-4 text-[14px] font-semibold transition disabled:opacity-45"
        >
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <ArrowUp className="size-4" aria-hidden="true" />}
          <span className="hidden sm:inline">{busy ? 'Searching' : 'Ask'}</span>
          <span className="sr-only sm:hidden">{busy ? 'Searching' : 'Ask'}</span>
        </button>
      </form>
    </div>
  );
}
