import { Link, useNavigate } from 'react-router';
import { Button } from '@/components/ui';
import { Flame, Target } from 'lucide-react';
import { z } from 'zod';
import { ModuleSummarySchema, ProgressSchema, useApi } from '@/lib/api';
import { examLabel, pct } from '@/lib/format';
import { languageName, useI18n } from '@/lib/i18n';
import { Bar, ErrorLine, LEVEL_KEYS, ListSkeleton, MasteryDots, PageTitle } from '@/components/bits';
import { cn } from '@/lib/utils';
import { loadDirection, sessionUrl } from '@/lib/direction';

const ModulesSchema = z.array(ModuleSummarySchema);
const LEVEL_BG = ['bg-border', 'bg-berry', 'bg-gold', 'bg-info', 'bg-evergreen'];

export function ProgressPage() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const progress = useApi(`/api/progress?tz=${new Date().getTimezoneOffset()}`, ProgressSchema);
  const modules = useApi('/api/modules', ModulesSchema);
  const p = progress.data;

  if (progress.error) return <div className="pt-8"><ErrorLine message={progress.error} onRetry={progress.reload} /></div>;
  if (!p) return <div className="pt-6"><ListSkeleton rows={5} /></div>;

  const totalCards = p.levels.reduce((a, b) => a + b, 0);
  const hasHistory = p.history.some((h) => h.reviews > 0);

  return (
    <div className="animate-rise space-y-8">
      <PageTitle>{t('navProgress')}</PageTitle>

      <section className="-mt-4">
        <div className="flex items-end justify-between rounded-2xl bg-card p-5 shadow-card">
          <div>
            <p className="font-mono text-[40px] leading-none font-medium tabular">{p.dueToday}</p>
            <p className="mt-2 text-sm text-muted-foreground">{t('dueToday')}</p>
          </div>
          {p.dueNow > 0 && (
            <Button className="h-12 rounded-xl px-5 font-bold" onClick={() => void navigate(sessionUrl('due', undefined, loadDirection()))}>
              {t('startSession')}
            </Button>
          )}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <Stat label={t('retention')} value={pct(p.retention)} sub={t('thirtyDays')} />
          <Stat label={t('spelling')} value={pct(p.spellingAccuracy)} sub={t('thirtyDays')} />
          <Stat label={t('textbookAccuracy')} value={pct(p.textbookAccuracy)} sub={t('thirtyDays')} />
          <Stat
            label={t('streak')}
            value={String(p.streak)}
            icon={<Flame className={cn('h-5 w-5', p.streak > 0 ? 'text-lava' : 'text-muted-foreground')} aria-hidden />}
          />
        </div>
      </section>

      {totalCards > 0 && (
        <section>
          <h2 className="mb-3 text-base font-bold">{t('mastery')}</h2>
          <div className="flex h-3 overflow-hidden rounded-full bg-muted" role="img" aria-label={p.levels.map((n, i) => `${t(LEVEL_KEYS[i] ?? 'lvl0')}: ${n}`).join(', ')}>
            {p.levels.map((n, i) => (n > 0 ? <div key={i} className={LEVEL_BG[i]} style={{ width: `${(n / totalCards) * 100}%` }} /> : null))}
          </div>
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            {p.levels.map((n, i) => (
              <li key={i} className="inline-flex items-center gap-1.5">
                <span className={cn('h-2.5 w-2.5 rounded-full', LEVEL_BG[i])} aria-hidden />
                {t(LEVEL_KEYS[i] ?? 'lvl0')} <span className="font-mono tabular text-foreground">{n}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {hasHistory ? (
        <section className="rounded-2xl bg-card p-4 shadow-card">
          <h2 className="mb-1 text-base font-bold">{t('last14')}</h2>
          <table className="mt-3 w-full text-sm"><thead><tr><th className="text-left">{t('last14')}</th><th className="text-right">{t('reviews')}</th></tr></thead><tbody>{p.history.map((h) => <tr key={h.day}><td>{new Date(`${h.day}T12:00:00`).toLocaleDateString(lang, { weekday: 'short', month: 'short', day: 'numeric' })}</td><td className="text-right tabular">{h.reviews}</td></tr>)}</tbody></table>
        </section>
      ) : (
        <p className="rounded-2xl bg-card p-5 text-center text-muted-foreground shadow-card">{t('noProgress')}</p>
      )}

      {p.weak.length > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-base font-bold">{t('weakWords')}</h2>
            <Button variant="outline" className="h-11" onClick={() => void navigate(sessionUrl('weak', undefined, loadDirection()))}>
              <Target className="h-4 w-4" aria-hidden /> {t('practiceWeak')}
            </Button>
          </div>
          <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
            {p.weak.map((w) => (
              <li key={w.wordId} className="flex items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{w.term}</span>
                  <span className="block truncate text-sm text-muted-foreground">{w.translation}</span>
                </span>
                <MasteryDots level={w.mastery} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {p.mistakes.length > 0 && (
        <section>
          <h2 className="mb-3 text-base font-bold">{t('recurringMistakes')}</h2>
          <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
            {p.mistakes.map((m) => (
              <li key={m.wordId} className="flex items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">
                    {m.term} <span className="font-normal text-muted-foreground">— {m.translation}</span>
                  </span>
                  {m.lastWrong && <span className="block truncate text-sm text-muted-foreground">{t('lastAnswer', { x: m.lastWrong })}</span>}
                </span>
                <span className="shrink-0 font-mono text-sm text-destructive tabular">{t('missedTimes', { n: m.misses })}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {modules.data && modules.data.length > 0 && (
        <section>
          <h2 className="mb-3 text-base font-bold">{t('byModule')}</h2>
          <ul className="space-y-2">
            {modules.data.map((m) => (
              <li key={m.id}>
                <Link to={`/modules/${m.id}`} className="block rounded-2xl bg-card px-4 py-3 shadow-card hover:shadow-hover focus-visible:outline-2 focus-visible:outline-ring">
                  <span className="flex items-center justify-between gap-3">
                    <span className="truncate font-semibold">{m.name}</span>
                    <span className="font-mono text-sm tabular">{pct(m.mastery)}</span>
                  </span>
                  <Bar value={m.mastery} tone="success" className="mt-2" />
                  {m.examDate && (
                    <span className="mt-2 block text-sm text-gold-dark">
                      {examLabel(m.examDate, t)} · {t('readiness')} {pct(m.readiness)}
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {p.languages.length > 0 && (
        <section>
          <h2 className="mb-3 text-base font-bold">{t('byLanguage')}</h2>
          <ul className="space-y-3">
            {p.languages.map((l) => (
              <li key={`${l.source}-${l.target}`} className="rounded-2xl bg-card px-4 py-3 shadow-card">
                <span className="flex items-center justify-between gap-3">
                  <span className="truncate font-semibold">
                    {languageName(l.source ?? '', lang)} <span className="font-normal text-muted-foreground">→ {languageName(l.target ?? '', lang)}</span>
                  </span>
                  <span className="font-mono text-sm tabular">{pct(l.mastery)}</span>
                </span>
                <Bar value={l.mastery} tone="info" className="mt-2" />
                <span className="mt-1 block text-sm text-muted-foreground">{t('wordsCount', { n: l.words })}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Stat({ label, value, sub, icon }: { label: string; value: string; sub?: string; icon?: React.ReactNode }) {
  return (
    <div className="rounded-2xl bg-card p-4 shadow-card">
      <p className="flex items-center gap-1.5 font-mono text-[28px] leading-9 font-medium tabular">
        {icon}
        {value}
      </p>
      <p className="text-sm font-semibold text-foreground">{label}</p>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}
