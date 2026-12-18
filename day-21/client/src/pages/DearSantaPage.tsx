import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { z } from 'zod';
import { Button, Label, Textarea } from '@databricks/appkit-ui/react';
import { Citation, LetterBody, LetterSheet } from '../components/LetterSheet';
import { yearsAgo } from '../lib/format';
import { cn } from '../lib/utils';
import { scanFor } from '../../../shared/scans';
import { ScanPreview } from '../components/ScanParts';

const EXAMPLES: Array<{ title: string; letter: string }> = [
  {
    title: 'A parent far away',
    letter:
      "Dear Santa, my dad is deployed overseas this Christmas. I don't need many toys, maybe a Lego airplane, but please keep him safe and bring him home. Love, Maya",
  },
  {
    title: 'A list of favourites',
    letter:
      "Dear Santa, I have been really good this year. I would like a Barbie dream house, a toy kitchen so my dolls can cook, and a big bag of candy. Please bring my baby brother a teddy bear. Love, Ava",
  },
  {
    title: 'Something for others',
    letter:
      'Dear Santa, I want a new bike and a Nintendo Switch. But please also bring presents to the kids at the shelter who might not get any this year. Thank you, Leo',
  },
  {
    title: 'Someone who is sick',
    letter:
      'Dear Santa, my grandma has been in the hospital for a long time. Could you please help her get better? I would also really like a puppy. From Sam, age 7',
  },
];

const STAGES = [
  { id: 'reading', label: 'Reading your letter' },
  { id: 'searching', label: 'Searching the mailroom' },
  { id: 'comparing', label: 'Comparing wishes across time' },
  { id: 'writing', label: 'Writing the archivist’s note' },
] as const;
type StageId = (typeof STAGES)[number]['id'];

const Match = z.object({
  letter_key: z.string(),
  publication_date: z.string().nullable(),
  letter_year: z.number().nullable(),
  letter_text: z.string(),
  newspaper_reference: z.string().nullable(),
  pdf_page: z.number().nullable(),
  source_url: z.string().nullable(),
  shared_ids: z.array(z.string()),
  shared: z.array(z.string()),
  note: z.string().nullable(),
  similarity: z.number(),
});
const Result = z.object({
  type: z.literal('result'),
  connection: z.string().nullable(),
  searched: z.number(),
  visitor: z.object({ highlightPhrases: z.array(z.string()).default([]) }).passthrough(),
  matches: z.array(Match),
});
const Event = z.union([
  z.object({ type: z.literal('stage'), stage: z.enum(['reading', 'searching', 'comparing', 'writing']) }),
  z.object({ type: z.literal('ping') }),
  z.object({ type: z.literal('error'), message: z.string() }),
  Result,
]);
type ResultT = z.infer<typeof Result>;

const StartError = z.object({ error: z.string() });

type EventT = z.infer<typeof Event>;

/** Posts the letter and reads the streamed progress events until the result arrives. */
async function postLetter(letter: string, onEvent: (ev: EventT) => void): Promise<void> {
  const res = await fetch('/api/dear-santa', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ letter }),
  });
  if (!res.ok || !res.body) {
    const body = StartError.safeParse(await res.json().catch(() => null));
    throw new Error(body.success ? body.data.error : 'The mailroom couldn’t take your letter. Please try again.');
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const chunk = await reader.read();
    buffer += decoder.decode(chunk.value ?? new Uint8Array(), { stream: !chunk.done });
    const lines = buffer.split('\n');
    buffer = chunk.done ? '' : (lines.pop() ?? '');
    for (const line of lines) {
      if (!line.trim()) continue;
      const ev = Event.safeParse(JSON.parse(line));
      if (!ev.success) continue;
      if (ev.data.type === 'error') throw new Error(ev.data.message);
      onEvent(ev.data);
    }
    if (chunk.done) return;
  }
}

/** The original clipping for a matched letter, when it is one of the scanned four. */
function MatchScan({ letterKey }: { letterKey: string }) {
  const scan = scanFor(letterKey);
  if (!scan) return null;
  return (
    <Link to={`/letters/${letterKey}`} className="mb-4 block focus-visible:outline-2 focus-visible:outline-ring" aria-label="See the original newspaper scan">
      <ScanPreview scan={scan} className="border border-border" />
    </Link>
  );
}

export function DearSantaPage() {
  const [letter, setLetter] = useState('Dear Santa,\n\n');
  const [sentLetter, setSentLetter] = useState('');
  const [stage, setStage] = useState<StageId | null>(null);
  const [result, setResult] = useState<ResultT | null>(null);
  const [error, setError] = useState<string | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const busy = stage !== null;
  const trimmed = letter.replace(/^dear santa,?/i, '').trim();

  function send() {
    setError(null);
    setResult(null);
    setSentLetter(letter.trim());
    setStage('reading');
    postLetter(letter.trim(), (ev) => {
      if (ev.type === 'stage') setStage(ev.stage);
      else if (ev.type === 'result') {
        setResult(ev);
        requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      }
    })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.'))
      .finally(() => setStage(null));
  }

  const stageIndex = stage ? STAGES.findIndex((s) => s.id === stage) : -1;

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-12 sm:px-6 lg:px-8">
      <div className="grid grid-cols-1 gap-12 lg:grid-cols-12">
        <div className="lg:col-span-5 lg:pt-6">
          <h1 className="font-display text-5xl leading-[1.05] sm:text-6xl">Dear Santa</h1>
          <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
            Write a letter the way a child would today. The mailroom will find three children from 1909–1923 who wished for the
            same things — or felt the same way.
          </p>
          <div className="mt-8">
            <p className="mb-3 text-sm font-semibold">Or start from an example</p>
            <ul className="space-y-2">
              {EXAMPLES.map((ex) => (
                <li key={ex.title}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setLetter(ex.letter)}
                    className="w-full border-l-2 border-brass py-2 pl-4 text-left transition-colors duration-150 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
                  >
                    <span className="font-display text-xl">{ex.title}</span>
                    <span className="line-clamp-1 block text-sm text-muted-foreground">{ex.letter}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="lg:col-span-7">
          <form
            className="airmail-border letter-paper"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <div className="px-6 py-8 sm:px-10">
              <div className="mb-4 flex items-start justify-between gap-4">
                <Label htmlFor="santa-letter" className="font-display text-2xl text-ink">
                  Your letter
                </Label>
                <span className="stamp-edge flex h-16 w-14 shrink-0 flex-col items-center justify-center bg-accent text-center text-accent-foreground" aria-hidden="true">
                  <span className="font-display text-lg leading-none">{new Date().getFullYear()}</span>
                  <span className="text-[8px] font-bold tracking-[0.2em]">N. POLE</span>
                </span>
              </div>
              <Textarea
                id="santa-letter"
                value={letter}
                onChange={(e) => setLetter(e.target.value)}
                maxLength={2000}
                rows={9}
                disabled={busy}
                className="min-h-56 resize-y border-0 bg-transparent p-0 font-letter text-lg leading-8 text-ink shadow-none focus-visible:ring-0 [background-image:repeating-linear-gradient(transparent_0_31px,var(--paper-edge)_31px_32px)]"
                placeholder="Dear Santa, this year I would like…"
              />
              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-paper-edge pt-4">
                <span className="font-sans text-xs text-ink-faded">{letter.length} / 2,000 · Your letter isn’t saved.</span>
                <Button type="submit" size="lg" disabled={busy || trimmed.length < 10}>
                  {busy ? 'Sending…' : 'Send to the North Pole'}
                </Button>
              </div>
            </div>
          </form>
          {busy ? (
            <ol className="mt-6 space-y-2" aria-live="polite">
              {STAGES.map((s, i) => (
                <li key={s.id} className={cn('flex items-center gap-3 text-sm', i <= stageIndex ? 'text-foreground' : 'text-muted-foreground/60')}>
                  <span
                    aria-hidden="true"
                    className={cn('h-2.5 w-2.5 rounded-full', i < stageIndex ? 'bg-primary' : i === stageIndex ? 'animate-pulse bg-brass' : 'bg-border')}
                  />
                  {s.label}
                  {i === stageIndex ? '…' : ''}
                </li>
              ))}
            </ol>
          ) : null}
          {error ? (
            <p role="alert" className="mt-6 text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      </div>

      <div ref={resultRef} className="scroll-mt-24">
        {result ? (
          <section className="mt-20" aria-labelledby="answer">
            <div className="border-t-2 border-brass pt-10">
              <h2 id="answer" className="font-display text-4xl sm:text-5xl">
                {result.matches.length ? 'Your wishes, a century ago' : 'No match in the mailroom'}
              </h2>
              {result.connection ? (
                <p className="mt-6 max-w-3xl font-display text-2xl italic leading-relaxed text-foreground/90">{result.connection}</p>
              ) : null}
              {result.matches.length === 0 ? (
                <p className="mt-4 text-muted-foreground">
                  None of the archive’s letters shared these wishes. Try naming a gift or a person you’d like Santa to remember.
                </p>
              ) : null}
            </div>

            {result.matches.length ? (
              <div className="mt-12 grid grid-cols-1 gap-10 lg:grid-cols-12">
                <div className="lg:col-span-4">
                  <p className="mb-3 font-sans text-xs uppercase tracking-[0.12em] text-muted-foreground">Your letter · {new Date().getFullYear()}</p>
                  <div className="letter-paper px-6 py-6 lg:sticky lg:top-28">
                    <LetterBody text={sentLetter} aiPhrases={result.visitor.highlightPhrases} kinds={['gift', 'theme']} size="compact" />
                  </div>
                </div>
                <ol className="space-y-10 lg:col-span-8">
                  {result.matches.map((m, i) => (
                    <li key={m.letter_key} className="letter-rise" style={{ animationDelay: `${i * 140}ms` }}>
                      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                        <p className="font-display text-2xl">
                          {m.letter_year ?? 'Undated'}
                          {m.letter_year ? <span className="ml-2 text-base italic text-muted-foreground">{yearsAgo(m.letter_year)} years ago</span> : null}
                        </p>
                        <Link to={`/letters/${m.letter_key}`} className="text-sm font-semibold text-primary underline-offset-4 hover:underline">
                          Open in the mailroom
                        </Link>
                      </div>
                      {m.note ? <p className="mb-4 text-foreground/90">{m.note}</p> : null}
                      {m.shared.length ? (
                        <ul className="mb-4 flex flex-wrap gap-2" aria-label="What you share">
                          {m.shared.map((s) => (
                            <li key={s} className="rounded-full border border-brass/60 bg-wish/40 px-3 py-0.5 text-sm text-foreground">
                              {s}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      <MatchScan letterKey={m.letter_key} />
                      <LetterSheet letter={m} highlightIds={m.shared_ids} kinds={['gift', 'theme']} footer={<Citation letter={m} />} />
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
            <p className="mt-12 text-xs text-muted-foreground">
              AI read your letter and wrote the notes above; matching letters were chosen from {result.searched} candidates by
              shared wishes and by meaning. Historical letters are shown as transcribed, never rewritten.
            </p>
          </section>
        ) : null}
      </div>
    </div>
  );
}
