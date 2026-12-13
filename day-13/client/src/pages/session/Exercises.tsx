import { useEffect, useRef, useState } from 'react';
import { Button } from '@databricks/appkit-ui/react';
import { AlertTriangle, CheckCircle2, Lightbulb, Sparkles, Volume2, XCircle } from 'lucide-react';
import { z } from 'zod';
import { api, type Item } from '@/lib/api';
import { diffMarks, variants, type Verdict } from '@/lib/answer';
import { languageName, useI18n, type TKey } from '@/lib/i18n';
import { usePrefs } from '@/lib/prefs';
import { canSpeak, onVoicesReady, speak } from '@/lib/speech';
import { cn } from '@/lib/utils';
import { AnswerInput } from '@/components/AnswerInput';
import { evaluateAnswer, expectedFor, recordReview, type Evaluation } from './evaluate';

const clock = () => performance.now();

export interface Outcome {
  item: Item;
  answer: string;
  expected: string;
  /** Verdict known right away (null in test mode, where grading runs in the background). */
  known: Verdict | null;
  result: Promise<{ verdict: Verdict; reviewId: string | null }>;
}

const VERDICT_KEY: Record<Verdict, TKey> = {
  correct: 'v_correct',
  alternative: 'v_alternative',
  accent: 'v_accent',
  spelling: 'v_spelling',
  grammar: 'v_grammar',
  partial: 'v_partial',
  incorrect: 'v_incorrect',
};

function useSpeakable(lang: string) {
  const [ok, setOk] = useState(() => canSpeak(lang));
  useEffect(() => onVoicesReady(() => setOk(canSpeak(lang))), [lang]);
  return ok;
}

export function SpeakButton({ text, lang }: { text: string; lang: string }) {
  const { t } = useI18n();
  const ok = useSpeakable(lang);
  if (!ok) return null;
  return (
    <button
      type="button"
      onClick={() => speak(text, lang)}
      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      aria-label={t('listen')}
    >
      <Volume2 className="h-5 w-5" aria-hidden />
    </button>
  );
}

const MnemonicSchema = z.object({ mnemonic: z.string() });

/** "Memory trick" button: asks the AI for an Eselsbrücke for this word and shows it inline. */
export function MnemonicButton({ item }: { item: Item }) {
  const { t, lang } = useI18n();
  const [text, setText] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle');
  const saved = item.mnemonics[lang];

  const load = (again: boolean) => {
    if (!again && saved) {
      setText(saved);
      return;
    }
    setState('loading');
    api.send('POST', `/api/words/${item.wordId}/mnemonic`, { uiLang: lang, again }, MnemonicSchema).then(
      (r) => {
        setText(r.mnemonic);
        setState('idle');
      },
      () => setState('failed'),
    );
  };

  if (text) {
    return (
      <div className="animate-rise rounded-2xl bg-gold-soft p-4 text-left">
        <p className="mb-1 flex items-center gap-1.5 text-[12px] font-bold text-gold-dark">
          <Sparkles className="h-4 w-4" aria-hidden /> {t('mnemonic')}
        </p>
        <p className="text-base text-foreground" aria-live="polite">
          {state === 'loading' ? t('mnemonicLoading') : text}
        </p>
        <button
          type="button"
          onClick={() => load(true)}
          disabled={state === 'loading'}
          className="mt-1 min-h-11 text-sm font-semibold text-gold-dark underline-offset-4 hover:underline disabled:opacity-50"
        >
          {t('mnemonicAnother')}
        </button>
        {state === 'failed' && <p className="text-sm text-destructive">{t('mnemonicFailed')}</p>}
      </div>
    );
  }
  return (
    <div>
      <button
        type="button"
        onClick={() => load(false)}
        disabled={state === 'loading'}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-sm font-semibold whitespace-nowrap text-gold-dark shadow-card transition hover:shadow-hover disabled:opacity-60"
      >
        <Sparkles className="h-4 w-4" aria-hidden />
        {state === 'loading' ? t('mnemonicLoading') : t('mnemonic')}
      </button>
      {state === 'failed' && <p className="mt-1 text-sm text-destructive">{t('mnemonicFailed')}</p>}
    </div>
  );
}

function GrammarLine({ item }: { item: Item }) {
  const bits = [item.grammar, item.gender && !item.grammar?.includes(item.gender) ? item.gender : null].filter(Boolean);
  if (!bits.length) return null;
  return <p className="mt-2 text-base text-muted-foreground">{bits.join(' · ')}</p>;
}

function DirectionLabel({ item }: { item: Item }) {
  const { lang } = useI18n();
  return (
    <p className="text-[12px] font-semibold tracking-[0.02em] whitespace-nowrap text-muted-foreground">
      {languageName(item.promptLang, lang)} → {languageName(item.answerLang, lang)}
    </p>
  );
}

function Prompt({ item }: { item: Item }) {
  const { t } = useI18n();
  if (item.exercise === 'context' && item.context) {
    const [before, after] = item.context.sentence.split('___');
    return (
      <div className="text-center">
        <p className="sr-only">{t('fillBlank')}</p>
        <p lang={item.sourceLang} className="text-[24px] leading-[34px] font-semibold tracking-[-0.01em]">
          {before}
          <span className="mx-1 inline-block min-w-16 border-b-2 border-lava align-baseline">&nbsp;</span>
          {after}
        </p>
        <p className="mt-3 text-base text-muted-foreground">{item.context.hint}</p>
      </div>
    );
  }
  const promptIsTerm = item.direction === 'recognize';
  return (
    <div className="text-center">
      <div className="flex items-center justify-center gap-1">
        <h2 lang={item.promptLang} className="text-[36px] leading-[44px] font-bold tracking-[-0.025em] break-words">
          {item.prompt}
        </h2>
        {promptIsTerm && <SpeakButton text={item.term} lang={item.sourceLang} />}
      </div>
      {promptIsTerm ? <GrammarLine item={item} /> : item.pos && <p className="mt-2 text-base text-muted-foreground">{item.pos}</p>}
    </div>
  );
}

function Highlighted({ answer, target, lang }: { answer: string; target: string; lang: string }) {
  return (
    <span lang={lang}>
      {diffMarks(answer, target).map((p, i) =>
        p.kind === 'diff' ? (
          <mark key={i} className="rounded-sm bg-gold-soft px-0.5 text-gold-dark underline decoration-2 underline-offset-4">
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </span>
  );
}

function Feedback({
  item,
  answer,
  evaluation,
}: {
  item: Item;
  answer: string;
  evaluation: Evaluation;
}) {
  const { t } = useI18n();
  const v = evaluation.verdict;
  const tone = v === 'correct' ? 'success' : v === 'incorrect' ? 'error' : 'warning';
  const Icon = tone === 'success' ? CheckCircle2 : tone === 'error' ? XCircle : AlertTriangle;
  const exact = variants(evaluation.expected).includes(evaluation.closest) ? evaluation.closest : evaluation.expected;
  const showDiff = answer.trim() && (v === 'spelling' || v === 'accent' || v === 'grammar');
  return (
    <div role="status" aria-live="polite" className="animate-rise space-y-4">
      <p className={cn('flex items-center gap-2 text-lg font-bold', tone === 'success' ? 'text-success' : tone === 'error' ? 'text-destructive' : 'text-warning')}>
        <Icon className="h-6 w-6 shrink-0" aria-hidden />
        {t(VERDICT_KEY[v])}
      </p>
      {evaluation.verdict !== 'correct' && (
        <div className="space-y-2 rounded-2xl bg-card p-4 shadow-card">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[12px] font-semibold text-muted-foreground">{t('textbook')}</p>
              <p className="text-[22px] leading-8 font-semibold break-words">
                {showDiff ? <Highlighted answer={answer} target={exact} lang={item.answerLang} /> : <span lang={item.answerLang}>{evaluation.expected}</span>}
              </p>
            </div>
            {item.direction === 'produce' && <SpeakButton text={evaluation.expected} lang={item.sourceLang} />}
          </div>
          {answer.trim() && (
            <p className="text-base text-muted-foreground">
              {t('you')}: <span className={cn(v === 'incorrect' && 'line-through decoration-destructive/60')}>{answer}</span>
            </p>
          )}
          {item.direction === 'produce' && <GrammarLine item={item} />}
          {item.exercise === 'context' && <p className="text-sm text-muted-foreground">{item.term} — {item.translation}</p>}
        </div>
      )}
      {evaluation.feedback && <p className="text-base text-foreground">{evaluation.feedback}</p>}
      {v !== 'correct' && <MnemonicButton item={item} />}
    </div>
  );
}

/** Typed recall (also used for context sentences). In test mode it records silently and moves on. */
export function TypedExercise({ item, test, onDone }: { item: Item; test: boolean; onDone: (o: Outcome) => void }) {
  const { t, lang } = useI18n();
  const { prefs } = usePrefs();
  const [answer, setAnswer] = useState('');
  const [phase, setPhase] = useState<'answer' | 'checking' | 'feedback'>('answer');
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);
  const [hint, setHint] = useState(0);
  const started = useRef(0);
  const reviewPromise = useRef<Promise<string | null>>(Promise.resolve(null));
  const advanceTimer = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const continueRef = useRef<HTMLButtonElement | null>(null);
  const expected = expectedFor(item);

  useEffect(() => {
    started.current = clock();
    inputRef.current?.focus();
    if (prefs.autoSpeak && item.direction === 'recognize' && item.exercise !== 'context') speak(item.term, item.sourceLang);
    return () => {
      if (advanceTimer.current) window.clearTimeout(advanceTimer.current);
    };
  }, [item, prefs.autoSpeak]);

  const finish = (ev: Evaluation, ans: string, id: Promise<string | null>) =>
    onDone({ item, answer: ans, expected: ev.expected, known: ev.verdict, result: id.then((reviewId) => ({ verdict: ev.verdict, reviewId })) });

  const submit = async (given: string) => {
    if (phase !== 'answer') return;
    const ms = clock() - started.current;
    const mode = test ? 'test' : item.exercise === 'context' ? 'context' : 'typed';
    if (test) {
      const result = evaluateAnswer(item, given, lang, prefs.strictAccents).then(async (ev) => ({
        verdict: ev.verdict,
        reviewId: await recordReview(item, ev.verdict, given, mode, ms, false),
      }));
      onDone({ item, answer: given, expected, known: null, result });
      return;
    }
    setPhase('checking');
    const ev = await evaluateAnswer(item, given, lang, prefs.strictAccents);
    setEvaluation(ev);
    setPhase('feedback');
    const p = recordReview(item, ev.verdict, given, mode, ms, hint > 0);
    reviewPromise.current = p;
    if (prefs.autoSpeak && item.direction === 'produce') speak(item.term, item.sourceLang);
    if (ev.verdict === 'correct') {
      advanceTimer.current = window.setTimeout(() => finish(ev, given, p), 750);
    } else {
      requestAnimationFrame(() => continueRef.current?.focus());
    }
  };

  const giveHint = () => {
    const first = variants(expected)[0] ?? expected;
    const next = Math.min(hint + 1, [...first].length);
    setHint(next);
    setAnswer([...first].slice(0, next).join(''));
    inputRef.current?.focus();
  };

  const tone = phase !== 'feedback' || !evaluation ? 'neutral' : evaluation.verdict === 'correct' ? 'success' : evaluation.verdict === 'incorrect' ? 'error' : 'warning';

  return (
    <div className="flex flex-col">
      <div className="flex min-h-[30dvh] flex-col items-center justify-center gap-4 py-6">
        <DirectionLabel item={item} />
        <Prompt item={item} />
      </div>

      <label htmlFor="answer" className="sr-only">
        {item.direction === 'recognize' ? t('typeMeaning') : t('typeWord')}
      </label>
      <AnswerInput
        id="answer"
        inputRef={inputRef}
        value={answer}
        onChange={setAnswer}
        onSubmit={() => {
          if (phase === 'feedback' && evaluation) finish(evaluation, answer, reviewPromise.current);
          else void submit(answer);
        }}
        lang={item.answerLang}
        placeholder={item.direction === 'recognize' ? t('typeMeaning') : t('typeWord')}
        disabled={phase !== 'answer'}
        tone={tone}
        shake={phase === 'feedback' && evaluation?.verdict === 'incorrect'}
      />

      <div className="mt-6">
        {phase === 'feedback' && evaluation ? (
          <div className="space-y-6">
            <Feedback item={item} answer={answer} evaluation={evaluation} />
            <Button ref={continueRef} size="lg" className="h-14 w-full rounded-xl text-base font-bold" onClick={() => finish(evaluation, answer, reviewPromise.current)}>
              {t('continue')}
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <Button size="lg" className="h-14 w-full rounded-xl text-base font-bold" disabled={phase === 'checking' || !answer.trim()} onClick={() => void submit(answer)}>
              {phase === 'checking' ? t('checking') : t('check')}
            </Button>
            <div className="flex items-center justify-between">
              <button type="button" onClick={() => void submit('')} disabled={phase !== 'answer'} className="min-h-11 px-1 text-sm font-semibold text-muted-foreground hover:text-foreground">
                {t('dontKnow')}
              </button>
              {!test && (
                <button type="button" onClick={giveHint} disabled={phase !== 'answer'} className="inline-flex min-h-11 items-center gap-1.5 px-1 text-sm font-semibold text-muted-foreground hover:text-foreground">
                  <Lightbulb className="h-4 w-4" aria-hidden /> {t('hint')}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function FlashcardExercise({ item, onDone }: { item: Item; onDone: (o: Outcome) => void }) {
  const { t } = useI18n();
  const [revealed, setRevealed] = useState(false);
  const started = useRef(0);
  useEffect(() => {
    started.current = clock();
  }, [item]);
  const rate = (r: number) => {
    const verdict: Verdict = r === 1 ? 'incorrect' : 'correct';
    const id = recordReview(item, verdict, '', 'flashcard', clock() - started.current, false, r);
    onDone({ item, answer: '', expected: item.expected, known: verdict, result: id.then((reviewId) => ({ verdict, reviewId })) });
  };
  const ratings: { r: number; key: TKey; cls: string }[] = [
    { r: 1, key: 'again', cls: 'text-destructive' },
    { r: 2, key: 'hard', cls: 'text-warning' },
    { r: 3, key: 'good', cls: 'text-success' },
    { r: 4, key: 'easy', cls: 'text-info' },
  ];
  return (
    <div className="flex flex-col">
      <button
        type="button"
        onClick={() => setRevealed(true)}
        className="flex min-h-[44dvh] flex-col items-center justify-center gap-4 rounded-3xl bg-card px-6 py-8 text-center shadow-card focus-visible:outline-2 focus-visible:outline-ring"
      >
        <DirectionLabel item={item} />
        <span lang={item.promptLang} className="text-[36px] leading-[44px] font-bold tracking-[-0.025em] break-words">
          {item.prompt}
        </span>
        {revealed ? (
          <span className="animate-rise">
            <span lang={item.answerLang} className="block text-[24px] leading-8 font-semibold text-evergreen">
              {item.expected}
            </span>
            {item.grammar && <span className="mt-2 block text-base text-muted-foreground">{item.grammar}</span>}
          </span>
        ) : (
          <span className="text-sm font-semibold text-muted-foreground">{t('showAnswer')}</span>
        )}
      </button>
      <div className="mt-2 flex justify-center">
        <SpeakButton text={item.term} lang={item.sourceLang} />
      </div>
      {revealed && (
        <div className="mt-2 flex justify-center">
          <MnemonicButton item={item} />
        </div>
      )}
      {revealed && (
        <div className="mt-4 grid grid-cols-4 gap-2 animate-rise">
          {ratings.map(({ r, key, cls }) => (
            <button
              key={r}
              type="button"
              onClick={() => rate(r)}
              className={cn('min-h-14 rounded-xl border border-border bg-card text-sm font-bold shadow-card transition hover:shadow-hover', cls)}
            >
              {t(key)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function IntroCard({ item, onDone }: { item: Item; onDone: () => void }) {
  const { t } = useI18n();
  const { prefs } = usePrefs();
  useEffect(() => {
    if (prefs.autoSpeak) speak(item.term, item.sourceLang);
  }, [item, prefs.autoSpeak]);
  return (
    <div className="flex flex-col">
      <div className="flex min-h-[44dvh] flex-col items-center justify-center gap-3 py-6 text-center">
        <p className="text-[12px] font-bold tracking-[0.02em] text-lava">{t('newWord')}</p>
        <div className="flex items-center gap-1">
          <h2 lang={item.sourceLang} className="text-[40px] leading-[48px] font-bold tracking-[-0.03em] break-words">
            {item.term}
          </h2>
          <SpeakButton text={item.term} lang={item.sourceLang} />
        </div>
        <GrammarLine item={item} />
        <p className="mt-4 text-[24px] leading-8 font-semibold text-evergreen">{item.translation}</p>
        {item.example && (
          <p lang={item.sourceLang} className="mt-4 max-w-[34ch] text-base text-muted-foreground italic">
            {item.example}
          </p>
        )}
        <div className="mt-5 w-full">
          <MnemonicButton item={item} />
        </div>
      </div>
      <Button autoFocus size="lg" className="h-14 w-full rounded-xl text-base font-bold" onClick={onDone}>
        {t('gotIt')}
      </Button>
    </div>
  );
}
