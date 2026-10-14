import { Fragment, type ReactNode } from 'react';

/**
 * Minimal, dependency-free, safe markdown renderer for short AI-generated prose
 * (suspect replies, verdicts, reveals). Supports **bold**, *italic* / _italic_,
 * paragraph breaks (blank line) and single line breaks. No raw HTML is ever
 * rendered, so this is XSS-safe by construction.
 */
export function Markdown({ text, className = '' }: { text: string; className?: string }) {
  const paragraphs = text.trim().split(/\n{2,}/);
  return (
    <div className={className}>
      {paragraphs.map((para, pi) => (
        <p key={pi} className={pi > 0 ? 'mt-2' : undefined}>
          {para.split('\n').map((line, li) => (
            <Fragment key={li}>
              {li > 0 && <br />}
              {renderInline(line)}
            </Fragment>
          ))}
        </p>
      ))}
    </div>
  );
}

// Matches **bold**, *italic*, or _italic_ (non-greedy, no nested markers).
const INLINE = /\*\*([^*]+)\*\*|\*([^*\n]+)\*|_([^_\n]+)_/g;

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  let key = 0;
  let m: RegExpExecArray | null;
  INLINE.lastIndex = 0;
  while ((m = INLINE.exec(text)) !== null) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    if (m[1] != null) {
      nodes.push(
        <strong key={key++} className="font-bold">
          {m[1]}
        </strong>,
      );
    } else {
      const inner = m[2] ?? m[3] ?? '';
      nodes.push(
        <em key={key++} className="italic opacity-80">
          {inner}
        </em>,
      );
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}
