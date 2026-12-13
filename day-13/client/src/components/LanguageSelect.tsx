import { LANGUAGE_CODES, languageName, useI18n } from '@/lib/i18n';
import { ChevronDown } from 'lucide-react';

export function LanguageSelect({
  id,
  label,
  value,
  onChange,
  allowDetect,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  allowDetect?: boolean;
}) {
  const { t, lang } = useI18n();
  const codes = LANGUAGE_CODES.includes(value) || !value ? LANGUAGE_CODES : [value, ...LANGUAGE_CODES];
  const sorted = [...codes].sort((a, b) => languageName(a, lang).localeCompare(languageName(b, lang), lang));
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">
        {label}
      </label>
      <div className="relative">
        <select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-12 w-full appearance-none rounded-[10px] border border-input bg-card pr-9 pl-3 text-base text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/25"
        >
          {allowDetect && <option value="">{t('autoDetect')}</option>}
          {sorted.map((c) => (
            <option key={c} value={c}>
              {languageName(c, lang)}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      </div>
    </div>
  );
}
