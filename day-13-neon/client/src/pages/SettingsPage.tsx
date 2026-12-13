import { Switch } from '@/components/ui';
import { useState } from 'react';
import type { Prefs } from '@/lib/api';
import { useI18n, type UiLang } from '@/lib/i18n';
import { usePrefs } from '@/lib/prefs';
import { cn } from '@/lib/utils';
import { PageTitle } from '@/components/bits';

function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold">{label}</legend>
      <div className="grid gap-1 rounded-xl bg-muted p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            aria-pressed={o.value === value}
            onClick={() => onChange(o.value)}
            className={cn(
              'min-h-11 rounded-lg px-2 text-sm font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ring',
              o.value === value ? 'bg-card text-foreground shadow-card' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function SettingsPage() {
  const { t } = useI18n();
  const { prefs, update, user } = usePrefs();
  const [deleting, setDeleting] = useState(false);
  const [deleteMessage, setDeleteMessage] = useState('');
  async function deleteData() {
    if (!window.confirm(t('deleteAllDataConfirm'))) return;
    setDeleting(true); setDeleteMessage('');
    try {
      const res = await fetch('/api/data', { method: 'DELETE' });
      if (!res.ok) throw new Error('delete failed');
      setDeleteMessage(t('dataDeleted'));
    } catch { setDeleteMessage(t('dataDeleteFailed')); }
    finally { setDeleting(false); }
  }
  const set = (patch: Partial<Prefs>) => void update(patch).catch(() => undefined);

  const langs: { value: UiLang; label: string }[] = [
    { value: 'en', label: 'English' },
    { value: 'nl', label: 'Nederlands' },
    { value: 'de', label: 'Deutsch' },
  ];

  return (
    <div className="animate-rise">
      <PageTitle>{t('navSettings')}</PageTitle>
      <div className="space-y-7">
        <Segmented label={t('appLanguage')} options={langs} value={prefs.uiLang} onChange={(v) => set({ uiLang: v })} />
        <Segmented
          label={t('practiceStyle')}
          options={[
            { value: 'mixed', label: t('styleMixed') },
            { value: 'typed', label: t('styleTyped') },
            { value: 'flashcards', label: t('styleFlashcards') },
          ]}
          value={prefs.style}
          onChange={(v) => set({ style: v })}
        />
        <Segmented label={t('sessionLength')} options={[10, 20, 30, 50].map((n) => ({ value: n, label: String(n) }))} value={prefs.sessionSize} onChange={(v) => set({ sessionSize: v })} />
        <Segmented label={t('newPerSession')} options={[0, 5, 8, 12, 20].map((n) => ({ value: n, label: String(n) }))} value={prefs.newPerSession} onChange={(v) => set({ newPerSession: v })} />
        <Segmented
          label={t('targetRetention')}
          options={[0.85, 0.9, 0.95].map((n) => ({ value: n, label: `${Math.round(n * 100)}%` }))}
          value={prefs.retention}
          onChange={(v) => set({ retention: v })}
        />

        <div className="divide-y divide-border rounded-2xl border border-border bg-card">
          <label htmlFor="s-speak" className="flex min-h-14 items-center justify-between gap-4 px-4">
            <span className="text-base">{t('autoSpeak')}</span>
            <Switch id="s-speak" checked={prefs.autoSpeak} onCheckedChange={(v) => set({ autoSpeak: v })} />
          </label>
          <label htmlFor="s-accents" className="flex min-h-14 items-center justify-between gap-4 px-4">
            <span className="text-base">{t('strictAccents')}</span>
            <Switch id="s-accents" checked={prefs.strictAccents} onCheckedChange={(v) => set({ strictAccents: v })} />
          </label>
        </div>

        <div><button type="button" disabled={deleting} className="text-sm text-destructive underline disabled:opacity-50" onClick={() => void deleteData()}>{t('deleteAllData')}</button>{deleteMessage && <p role="status" className="mt-2 text-sm">{deleteMessage}</p>}</div>
        {user && <p className="text-sm text-muted-foreground">{t('signedInAs', { x: user })}</p>}
        <p className="pt-4 text-center text-xs text-muted-foreground">{t('footer')}</p>
      </div>
    </div>
  );
}
