import { Link } from 'react-router';
import { Button } from '@databricks/appkit-ui/react';
import { CalendarDays, Plus } from 'lucide-react';
import { z } from 'zod';
import { ModuleSummarySchema, useApi } from '@/lib/api';
import { examLabel, pct } from '@/lib/format';
import { languageName, useI18n } from '@/lib/i18n';
import { Bar, ErrorLine, ListSkeleton, PageTitle } from '@/components/bits';

const ModulesSchema = z.array(ModuleSummarySchema);

export function ModulesPage() {
  const { t, lang } = useI18n();
  const { data, error, reload } = useApi('/api/modules', ModulesSchema);

  return (
    <div className="animate-rise">
      <PageTitle
        action={
          <Button asChild size="icon" className="h-12 w-12 rounded-full shadow-card" aria-label={t('newModule')}>
            <Link to="/modules/new">
              <Plus className="h-6 w-6" aria-hidden />
            </Link>
          </Button>
        }
      >
        {t('navModules')}
      </PageTitle>

      {error && <ErrorLine message={error} onRetry={reload} />}
      {!data && !error && <ListSkeleton rows={4} />}
      {data && data.length === 0 && (
        <div className="flex flex-col items-center gap-6 py-20 text-center">
          <p className="text-lg text-muted-foreground">{t('noModules')}</p>
          <Button asChild size="lg" className="h-14 rounded-xl px-8 text-base font-bold">
            <Link to="/modules/new">
              <Plus className="h-5 w-5" aria-hidden /> {t('newModule')}
            </Link>
          </Button>
        </div>
      )}
      {data && data.length > 0 && (
        <ul className="space-y-3">
          {data.map((m) => (
            <li key={m.id}>
              <Link
                to={`/modules/${m.id}`}
                className="flex items-center gap-4 rounded-2xl border border-border bg-card p-3 shadow-card transition duration-200 hover:-translate-y-0.5 hover:shadow-hover focus-visible:outline-2 focus-visible:outline-ring"
              >
                {m.coverImageId ? (
                  <img src={`/api/images/${m.coverImageId}`} alt="" className="h-16 w-14 shrink-0 rounded-lg border border-border object-cover" />
                ) : (
                  <span className="flex h-16 w-14 shrink-0 items-center justify-center rounded-lg bg-ice font-mono text-sm font-medium text-info uppercase">
                    {m.sourceLang}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base font-semibold">{m.name}</span>
                  <span className="block truncate text-sm text-muted-foreground">
                    {languageName(m.sourceLang, lang)} · {t('wordsCount', { n: m.words })}
                  </span>
                  <span className="mt-2 flex items-center gap-2">
                    <Bar value={m.mastery} tone="success" className="max-w-28" />
                    <span className="font-mono text-xs text-muted-foreground tabular">{pct(m.mastery)}</span>
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1.5">
                  {m.due > 0 && <span className="rounded-full bg-primary/10 px-2 py-0.5 font-mono text-xs font-medium text-primary tabular">{m.due}</span>}
                  {m.examDate && (
                    <span className="inline-flex items-center gap-1 text-xs text-gold-dark">
                      <CalendarDays className="h-3.5 w-3.5" aria-hidden />
                      {examLabel(m.examDate, t)}
                    </span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
