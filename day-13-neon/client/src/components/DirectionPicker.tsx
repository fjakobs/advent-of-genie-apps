import { useI18n } from '@/lib/i18n';
import { languageName } from '@/lib/i18n';
import { DIRECTIONS, saveDirection, type Direction } from '@/lib/direction';
import { cn } from '@/lib/utils';

/**
 * Choose which side of each word to practise. With one module's languages known, the labels
 * name them ("French → English"); otherwise they read "Word → meaning".
 */
export function DirectionPicker({
  value,
  onChange,
  sourceLang,
  targetLang,
  className,
}: {
  value: Direction;
  onChange: (d: Direction) => void;
  sourceLang?: string;
  targetLang?: string;
  className?: string;
}) {
  const { t, lang } = useI18n();
  const named = sourceLang && targetLang;
  const label = (d: Direction) => {
    if (d === 'both') return t('dirBoth');
    if (!named) return d === 'recognize' ? t('dirRecognize') : t('dirProduce');
    const a = languageName(sourceLang, lang);
    const b = languageName(targetLang, lang);
    return d === 'recognize' ? `${a} → ${b}` : `${b} → ${a}`;
  };
  return (
    <div role="radiogroup" aria-label={t('direction')} className={cn('grid grid-cols-3 gap-1 rounded-xl bg-muted p-1', className)}>
      {DIRECTIONS.map((d) => (
        <button
          key={d}
          type="button"
          role="radio"
          aria-checked={value === d}
          onClick={() => {
            saveDirection(d);
            onChange(d);
          }}
          className={cn(
            'min-h-11 rounded-lg px-1.5 text-[13px] leading-tight font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ring',
            value === d ? 'bg-card text-foreground shadow-card' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {label(d)}
        </button>
      ))}
    </div>
  );
}
