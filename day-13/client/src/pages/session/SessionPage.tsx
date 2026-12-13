import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Skeleton,
} from '@databricks/appkit-ui/react';
import { CheckCircle2, Sparkles, X } from 'lucide-react';
import { api, SessionSchema, type Item } from '@/lib/api';
import type { Verdict } from '@/lib/answer';
import { useI18n } from '@/lib/i18n';
import { pct } from '@/lib/format';
import { ErrorLine } from '@/components/bits';
import { FlashcardExercise, IntroCard, TypedExercise, type Outcome } from './Exercises';

interface Result {
  item: Item;
  answer: string;
  expected: string;
  verdict: Verdict | null;
}

const GOOD: Verdict[] = ['correct', 'alternative', 'accent'];

export function SessionPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const scope = params.get('scope') ?? 'due';
  const modules = params.get('modules');
  const dir = params.get('dir');
  const test = scope === 'test';
  const [round, setRound] = useState(0);
  const [queue, setQueue] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<Result[]>([]);
  const [requeued, setRequeued] = useState<Set<string>>(new Set());
  const [confirmExit, setConfirmExit] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams({ scope });
    if (modules) q.set('modules', modules);
    if (dir === 'recognize' || dir === 'produce') q.set('dir', dir);
    let alive = true;
    api.get(`/api/session?${q.toString()}`, SessionSchema).then(
      (s) => {
        if (!alive) return;
        setQueue(s.items);
        setIndex(0);
        setResults([]);
        setRequeued(new Set());
      },
      (e: unknown) => alive && setError(e instanceof Error ? e.message : 'Error'),
    );
    return () => {
      alive = false;
    };
  }, [scope, modules, dir, round]);

  const current = queue?.[index];
  const total = queue?.length ?? 0;
  const done = queue !== null && index >= total;
  const answeredCount = results.length;

  const advance = () => setIndex((i) => i + 1);

  const insertLater = (item: Item, gap: number) =>
    setQueue((q) => {
      if (!q) return q;
      const at = Math.min(q.length, index + 1 + gap);
      return [...q.slice(0, at), item, ...q.slice(at)];
    });

  const handleOutcome = (o: Outcome) => {
    const idx = results.length;
    setResults((r) => [...r, { item: o.item, answer: o.answer, expected: o.expected, verdict: o.known }]);
    void o.result.then(({ verdict }) =>
      setResults((r) => r.map((x, i) => (i === idx ? { ...x, verdict } : x))),
    );
    if (!test && o.known && !GOOD.includes(o.known) && !requeued.has(o.item.cardId)) {
      setRequeued((s) => new Set(s).add(o.item.cardId));
      insertLater({ ...o.item, exercise: o.item.exercise === 'flashcard' ? 'flashcard' : 'typed' }, 3);
    }
    advance();
  };

  const handleIntro = (item: Item) => {
    insertLater({ ...item, exercise: 'typed' }, 2);
    advance();
  };

  if (error) return <div className="pt-8"><ErrorLine message={error} onRetry={() => setRound((r) => r + 1)} /></div>;

  return (
    <div className="flex min-h-[calc(100dvh-64px)] flex-col sm:min-h-[calc(100dvh-76px)]">
      <div className="flex items-center gap-3 pt-4 pb-2">
        <button
          type="button"
          onClick={() => (answeredCount > 0 && !done ? setConfirmExit(true) : void navigate('/'))}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label={t('endSession')}
        >
          <X className="h-6 w-6" aria-hidden />
        </button>
        <div
          className="h-2 flex-1 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={Math.min(index, total)}
        >
          <div className="h-full rounded-full bg-evergreen transition-[width] duration-300" style={{ width: `${total ? (Math.min(index, total) / total) * 100 : 0}%` }} />
        </div>
        <span className="w-14 text-right font-mono text-sm text-muted-foreground tabular">
          {Math.min(index + 1, total)}/{total}
        </span>
      </div>

      <div className="flex-1">
        {queue === null ? (
          <div className="space-y-6 pt-20">
            <Skeleton className="mx-auto h-12 w-48" />
            <Skeleton className="h-16 w-full rounded-xl" />
          </div>
        ) : total === 0 ? (
          <div className="flex min-h-[50dvh] flex-col items-center justify-center gap-6 text-center">
            <p className="text-lg text-muted-foreground">{t('nothingToPractice')}</p>
            <Button asChild variant="outline" className="h-12">
              <Link to="/">{t('done')}</Link>
            </Button>
          </div>
        ) : done ? (
          <Summary results={results} test={test} onAgain={() => setRound((r) => r + 1)} />
        ) : current ? (
          <div key={`${index}-${current.cardId}`} className="animate-rise">
            {current.exercise === 'intro' ? (
              <IntroCard item={current} onDone={() => handleIntro(current)} />
            ) : current.exercise === 'flashcard' && !test ? (
              <FlashcardExercise item={current} onDone={handleOutcome} />
            ) : (
              <TypedExercise item={current} test={test} onDone={handleOutcome} />
            )}
          </div>
        ) : null}
      </div>

      <AlertDialog open={confirmExit} onOpenChange={setConfirmExit}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('exitTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('exitBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('keepGoing')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void navigate('/')}>{t('endSession')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Summary({
  results,
  test,
  onAgain,
}: {
  results: Result[];
  test: boolean;
  onAgain: () => void;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const graded = results.filter((r) => r.verdict !== null);
  const pending = results.length - graded.length;
  const good = graded.filter((r) => r.verdict && GOOD.includes(r.verdict)).length;
  const score = graded.length ? good / graded.length : null;
  const firstMiss = new Map<string, Result>();
  for (const r of results) if (r.verdict && r.verdict !== 'correct' && !firstMiss.has(r.item.cardId)) firstMiss.set(r.item.cardId, r);
  const revisit = [...firstMiss.values()];

  return (
    <div className="animate-rise pt-10 text-center">
      <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-gold-soft text-gold-dark">
        {score !== null && score >= 0.9 ? <Sparkles className="h-8 w-8" aria-hidden /> : <CheckCircle2 className="h-8 w-8" aria-hidden />}
      </div>
      <h1 className="text-[30px] leading-[38px] font-bold tracking-[-0.025em]">{t('sessionComplete')}</h1>
      <div className="mt-8 grid grid-cols-2 gap-3">
        <div className="rounded-2xl bg-card p-4 shadow-card">
          <p className="font-mono text-[32px] leading-10 font-medium tabular">{pending ? '…' : pct(score)}</p>
          <p className="text-sm text-muted-foreground">{test ? t('score') : t('accuracy')}</p>
        </div>
        <div className="rounded-2xl bg-card p-4 shadow-card">
          <p className="font-mono text-[32px] leading-10 font-medium tabular">{results.length}</p>
          <p className="text-sm text-muted-foreground">{t('reviews')}</p>
        </div>
      </div>

      {revisit.length > 0 && (
        <section className="mt-8 text-left">
          <h2 className="mb-2 text-base font-bold">{t('toRevisit')}</h2>
          <ul className="divide-y divide-border rounded-2xl bg-card shadow-card">
            {revisit.map((r) => (
              <li key={r.item.cardId} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">
                    <span lang={r.item.promptLang}>{r.item.prompt}</span> → <span lang={r.item.answerLang} className="text-evergreen">{r.expected}</span>
                  </p>
                  {r.answer && <p className="truncate text-sm text-muted-foreground line-through decoration-destructive/50">{r.answer}</p>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="mt-10 space-y-3">
        <Button size="lg" className="h-14 w-full rounded-xl text-base font-bold" onClick={() => void navigate('/')}>
          {t('done')}
        </Button>
        <Button variant="ghost" className="h-12 w-full" onClick={onAgain}>
          {t('anotherRound')}
        </Button>
      </div>
    </div>
  );
}
