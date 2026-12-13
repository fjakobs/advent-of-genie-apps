import { Trash2 } from 'lucide-react';
import type { Entry } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

const field =
  'w-full min-w-0 rounded-md border border-transparent bg-transparent px-2 py-2 text-foreground outline-none transition-colors hover:border-border focus:border-ring focus:bg-card focus:ring-2 focus:ring-ring/20';

/** Editable list of extracted entries; keeps the textbook wording as typed. */
export function EntryEditor({ entries, onChange, sourceLang, targetLang }: { entries: Entry[]; onChange: (e: Entry[]) => void; sourceLang: string; targetLang: string }) {
  const { t } = useI18n();
  const set = (i: number, patch: Partial<Entry>) => onChange(entries.map((e, k) => (k === i ? { ...e, ...patch } : e)));
  return (
    <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
      {entries.map((e, i) => (
        <li key={i} className="flex items-start gap-1 px-2 py-2">
          <div className="min-w-0 flex-1">
            <input
              aria-label={`${t('term')} ${i + 1}`}
              lang={sourceLang || undefined}
              value={e.term}
              onChange={(ev) => set(i, { term: ev.target.value })}
              placeholder={t('term')}
              className={`${field} text-base font-semibold`}
            />
            <input
              aria-label={`${t('translation')} ${i + 1}`}
              lang={targetLang || undefined}
              value={e.translation}
              onChange={(ev) => set(i, { translation: ev.target.value })}
              placeholder={t('translation')}
              className={`${field} text-base`}
            />
            <input
              aria-label={`${t('grammar')} ${i + 1}`}
              value={e.grammar ?? ''}
              onChange={(ev) => set(i, { grammar: ev.target.value })}
              placeholder={t('grammar')}
              className={`${field} text-sm text-muted-foreground`}
            />
          </div>
          <button
            type="button"
            onClick={() => onChange(entries.filter((_, k) => k !== i))}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-destructive"
            aria-label={t('deleteWord')}
          >
            <Trash2 className="h-4 w-4" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}
