import { useRef, useState } from 'react';
import { insertAt, keySetFor, transliterateGreek } from '@/lib/keyboard';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

interface Props {
  id: string;
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  lang: string;
  placeholder: string;
  disabled?: boolean;
  tone?: 'neutral' | 'success' | 'warning' | 'error';
  shake?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

const GREEK_KEY = 'lexi.greekTranslit';

export function AnswerInput({ id, value, onChange, onSubmit, lang, placeholder, disabled, tone = 'neutral', shake, inputRef }: Props) {
  const { t } = useI18n();
  const localRef = useRef<HTMLInputElement | null>(null);
  const ref = inputRef ?? localRef;
  const keys = keySetFor(lang);
  const [greek, setGreek] = useState(() => (keys?.greek ?? false) && localStorage.getItem(GREEK_KEY) !== 'off');

  const insert = (text: string, isMark: boolean) => {
    const el = ref.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const next = insertAt(value, start, end, text, isMark);
    onChange(next.value);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(next.caret, next.caret);
    });
  };

  const toneClass =
    tone === 'success'
      ? 'border-success ring-2 ring-success/25'
      : tone === 'warning'
        ? 'border-warning ring-2 ring-warning/25'
        : tone === 'error'
          ? 'border-destructive ring-2 ring-destructive/20'
          : 'border-input focus:border-ring focus:ring-2 focus:ring-ring/25';

  return (
    <div>
      <input
        id={id}
        ref={ref}
        lang={lang}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(greek ? transliterateGreek(e.target.value) : e.target.value.normalize('NFC'))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onSubmit();
          }
        }}
        placeholder={placeholder}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="done"
        className={cn(
          'h-16 w-full rounded-xl border bg-card px-4 text-center text-[22px] font-medium text-foreground outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-muted-foreground/70 disabled:opacity-100',
          toneClass,
          shake && 'animate-shake',
        )}
      />
      {keys && !disabled && (
        <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]" role="group" aria-label={t('specialCharacters')}>
          {keys.greek && (
            <button
              type="button"
              aria-pressed={greek}
              onClick={() => {
                setGreek((g) => {
                  localStorage.setItem(GREEK_KEY, g ? 'off' : 'on');
                  return !g;
                });
                ref.current?.focus();
              }}
              className={cn(
                'h-11 shrink-0 rounded-lg border px-3 text-sm font-semibold transition-colors duration-150',
                greek ? 'border-evergreen bg-evergreen-soft text-evergreen' : 'border-border bg-card text-muted-foreground',
              )}
            >
              αβγ
            </button>
          )}
          {keys.marks.map((m) => (
            <KeyButton key={m.mark} label={m.label} onPress={() => insert(m.mark, true)} mark />
          ))}
          {keys.chars.map((c) => (
            <KeyButton key={c} label={c} onPress={() => insert(c, false)} />
          ))}
        </div>
      )}
    </div>
  );
}

function KeyButton({ label, onPress, mark }: { label: string; onPress: () => void; mark?: boolean }) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onPress}
      className={cn(
        'h-11 min-w-11 shrink-0 rounded-lg border border-border bg-card px-2 text-lg text-foreground transition-colors duration-100 hover:bg-muted active:bg-accent',
        mark && 'bg-muted font-semibold',
      )}
    >
      {label}
    </button>
  );
}
