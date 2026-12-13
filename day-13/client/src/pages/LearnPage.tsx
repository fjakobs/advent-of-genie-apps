import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  Button,
  Checkbox,
  Drawer,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  Skeleton,
} from '@databricks/appkit-ui/react';
import { CalendarDays, ClipboardCheck, Flame, Layers, Plus, Target } from 'lucide-react';
import { z } from 'zod';
import { ModuleSummarySchema, OverviewSchema, useApi } from '@/lib/api';
import { examLabel, pct, relativeTime } from '@/lib/format';
import { languageName, useI18n } from '@/lib/i18n';
import { usePrefs } from '@/lib/prefs';
import { ErrorLine } from '@/components/bits';
import { DirectionPicker } from '@/components/DirectionPicker';
import { loadDirection, sessionUrl, type Direction } from '@/lib/direction';

const ModulesSchema = z.array(ModuleSummarySchema);


export function LearnPage() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const { prefs } = usePrefs();
  const overview = useApi('/api/overview', OverviewSchema);
  const modules = useApi('/api/modules', ModulesSchema);
  const [picker, setPicker] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [dir, setDir] = useState<Direction>(loadDirection);

  const o = overview.data;
  const counts = !o ? { due: 0, fresh: 0 } : dir === 'both' ? { due: o.due, fresh: o.fresh } : o.byDirection[dir];
  const plannedNew = o ? Math.min(counts.fresh, prefs.newPerSession, Math.max(0, o.sessionSize - counts.due)) : 0;
  const hasWork = counts.due > 0 || plannedNew > 0;

  if (overview.error) return <div className="pt-8"><ErrorLine message={overview.error} onRetry={overview.reload} /></div>;

  if (!o) {
    return (
      <div className="space-y-6 pt-16">
        <Skeleton className="mx-auto h-24 w-40 rounded-2xl" />
        <Skeleton className="h-14 w-full rounded-xl" />
        <Skeleton className="h-28 w-full rounded-2xl" />
      </div>
    );
  }

  if (o.words === 0) {
    return (
      <section className="flex min-h-[70dvh] flex-col items-center justify-center text-center animate-rise">
        <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-3xl bg-evergreen-soft text-evergreen">
          <Layers className="h-9 w-9" aria-hidden />
        </div>
        <h1 className="mb-8 max-w-[18ch] text-[30px] leading-[38px] font-bold tracking-[-0.025em]">{t('emptyLearnTitle')}</h1>
        <Button asChild size="lg" className="h-14 w-full max-w-xs rounded-xl text-base font-bold">
          <Link to="/modules/new">
            <Plus className="h-5 w-5" aria-hidden /> {t('addModule')}
          </Link>
        </Button>
      </section>
    );
  }

  const exam = o.nextExam;

  return (
    <div className="animate-rise">
      <section className="flex flex-col items-center pt-14 pb-10 text-center">
        {hasWork ? (
          <>
            <p className="font-mono text-[64px] leading-none font-medium tracking-[-0.04em] tabular text-foreground">{counts.due + plannedNew}</p>
            <p className="mt-3 text-base text-muted-foreground">
              {counts.due > 0 && t('toReview', { n: counts.due })}
              {counts.due > 0 && plannedNew > 0 && <span aria-hidden> · </span>}
              {plannedNew > 0 && t('newCount', { n: plannedNew })}
            </p>
          </>
        ) : (
          <>
            <p className="text-[30px] leading-[38px] font-bold tracking-[-0.025em]">{t('allCaughtUp')}</p>
            <p className="mt-2 text-base text-muted-foreground">{t('nextReview', { time: relativeTime(o.nextDue, t) })}</p>
          </>
        )}
      </section>

      <DirectionPicker value={dir} onChange={setDir} className="mb-3" />
      <Button
        size="lg"
        className="h-14 w-full rounded-xl text-base font-bold shadow-card"
        onClick={() => void navigate(sessionUrl(hasWork ? 'due' : 'all', undefined, dir))}
      >
        {hasWork ? t('startSession') : t('practiceAnyway')}
      </Button>

      {exam && (
        <Link
          to={sessionUrl('exam', [exam.moduleId], dir)}
          className="mt-8 flex min-h-16 items-center gap-4 rounded-2xl border border-border bg-card px-4 py-3 shadow-card transition-shadow duration-200 hover:shadow-hover focus-visible:outline-2 focus-visible:outline-ring"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gold-soft text-gold-dark">
            <CalendarDays className="h-5 w-5" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{exam.name}</span>
            <span className="block text-sm text-muted-foreground">{examLabel(exam.date, t)}</span>
          </span>
          <span className="text-right">
            <span className="block font-mono text-lg font-medium tabular">{pct(exam.readiness)}</span>
            <span className="block text-xs text-muted-foreground">{t('ready')}</span>
          </span>
        </Link>
      )}

      <div className="mt-6 grid grid-cols-3 gap-3">
        <QuickAction icon={<Target className="h-5 w-5" aria-hidden />} label={t('weakWords')} disabled={o.weak === 0} onClick={() => void navigate(sessionUrl('weak', undefined, dir))} />
        <QuickAction icon={<Layers className="h-5 w-5" aria-hidden />} label={t('chooseModules')} onClick={() => setPicker(true)} />
        <QuickAction icon={<ClipboardCheck className="h-5 w-5" aria-hidden />} label={t('testYourself')} onClick={() => void navigate(sessionUrl('test', undefined, dir))} />
      </div>

      <Drawer open={picker} onOpenChange={setPicker}>
        <DrawerContent className="mx-auto max-w-[480px]">
          <DrawerHeader>
            <DrawerTitle>{t('chooseModules')}</DrawerTitle>
          </DrawerHeader>
          <ul className="max-h-[50dvh] overflow-y-auto px-4">
            {(modules.data ?? []).map((m) => {
              const checked = selected.includes(m.id);
              return (
                <li key={m.id}>
                  <label className="flex min-h-14 cursor-pointer items-center gap-3 border-b border-border py-2 last:border-0">
                    <Checkbox
                      checked={checked}
                      onCheckedChange={(v) => setSelected((s) => (v === true ? [...s, m.id] : s.filter((x) => x !== m.id)))}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{m.name}</span>
                      <span className="block text-sm text-muted-foreground">
                        {languageName(m.sourceLang, lang)} · {t('wordsCount', { n: m.words })}
                      </span>
                    </span>
                    {m.due > 0 && <span className="font-mono text-sm text-primary tabular">{m.due}</span>}
                  </label>
                </li>
              );
            })}
          </ul>
          <DirectionPicker value={dir} onChange={setDir} className="mx-4 mt-3" />
          <DrawerFooter className="grid grid-cols-2 gap-3">
            <Button variant="outline" className="h-12" disabled={!selected.length} onClick={() => void navigate(sessionUrl('test', selected, dir))}>
              {t('test')}
            </Button>
            <Button className="h-12" disabled={!selected.length} onClick={() => void navigate(sessionUrl('all', selected, dir))}>
              {t('practice')}
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>

      {o.words > 0 && <StreakLine />}
    </div>
  );
}

function QuickAction({ icon, label, onClick, disabled }: { icon: React.ReactNode; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-[88px] flex-col items-center justify-center gap-2 rounded-2xl bg-card px-2 text-center text-[13px] leading-tight font-semibold text-foreground shadow-card transition duration-150 hover:shadow-hover focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-45 disabled:shadow-none"
    >
      <span className="text-evergreen">{icon}</span>
      {label}
    </button>
  );
}

const StreakSchema = z.object({ streak: z.number() });

function StreakLine() {
  const { t } = useI18n();
  const p = useApi(`/api/progress?tz=${new Date().getTimezoneOffset()}`, StreakSchema);
  if (!p.data || p.data.streak < 1) return null;
  return (
    <p className="mt-10 flex items-center justify-center gap-2 text-sm text-muted-foreground">
      <Flame className="h-4 w-4 text-lava" aria-hidden />
      {t('streakDays', { n: p.data.streak })}
    </p>
  );
}
