import { Button, Label, Textarea } from '@databricks/appkit-ui/react';
import { ArrowRight, Loader2 } from 'lucide-react';
import { useId, useState, type FormEvent, type KeyboardEvent } from 'react';

export const EXAMPLES = [
  {
    label: 'A cosy lodge for four',
    text: "We're four exhausted elves looking for a cozy winter lodge with a fireplace or hot tub, under $300 per night.",
  },
  {
    label: 'The Alps on a budget',
    text: 'Find us somewhere in the European Alps, under $200 per night, with snow nearby.',
  },
  {
    label: 'Christmas markets and culture',
    text: 'I want to see Christmas markets, explore historic places, and stay somewhere festive.',
  },
  {
    label: 'Somewhere warm',
    text: "We're tired of snow. Find somewhere warm where elves can relax after Christmas.",
  },
];

export function Composer({
  onSubmit,
  busy,
  label,
  placeholder,
  submitLabel,
  initial = '',
  compact = false,
}: {
  onSubmit: (text: string) => void;
  busy: boolean;
  label: string;
  placeholder: string;
  submitLabel: string;
  initial?: string;
  compact?: boolean;
}) {
  const id = useId();
  const [text, setText] = useState(initial);
  const trimmed = text.trim();

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (trimmed.length < 2 || busy) return;
    onSubmit(trimmed);
    if (compact) setText('');
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <form onSubmit={submit} className="w-full">
      <Label htmlFor={id} className={compact ? 'mb-2 block text-sm font-medium' : 'mb-3 block text-base font-medium'}>
        {label}
      </Label>
      <div className={`flex flex-col gap-3 ${compact ? 'sm:flex-row sm:items-end' : ''}`}>
        <Textarea
          id={id}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          placeholder={placeholder}
          rows={compact ? 1 : 3}
          maxLength={600}
          className={`resize-none bg-background ${compact ? 'min-h-11 text-[15px]' : 'min-h-24 text-base leading-relaxed sm:text-lg'}`}
        />
        <div className={compact ? '' : 'flex flex-wrap items-center justify-between gap-3'}>
          {!compact && <p className="text-sm text-muted-foreground">Mention who is travelling, a budget, a place or the feel you want.</p>}
          <Button type="submit" size={compact ? 'default' : 'lg'} disabled={busy || trimmed.length < 2} className={compact ? 'h-11 w-full sm:w-auto' : ''}>
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <ArrowRight className="size-4" aria-hidden="true" />}
            {submitLabel}
          </Button>
        </div>
      </div>
    </form>
  );
}
