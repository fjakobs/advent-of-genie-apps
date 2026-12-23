import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@databricks/appkit-ui/react';

interface Props {
  title: string;
  /** Where the back button goes: a route, or a handler. */
  back: { label: string; to: string } | { label: string; onClick: () => void };
  /** One line under the title. */
  summary?: string;
  /** Right-aligned under the title on wide screens (e.g. steps). */
  children?: ReactNode;
}

/** Winter Studio page banner: the songbook skyline art with a back button and the page title on it. */
export function StudioBanner({ title, back, summary, children }: Props) {
  const backButton = (
    <>
      <ArrowLeft className="size-4" aria-hidden /> {back.label}
    </>
  );
  return (
    <header className="relative shrink-0 overflow-hidden border-b border-line bg-navy">
      <img
        src="/art/songbook.webp"
        alt=""
        aria-hidden
        className="absolute inset-0 size-full object-cover object-right"
        draggable={false}
      />
      {/* Keeps the title and summary readable over the skyline. */}
      <div aria-hidden className="absolute inset-0 bg-gradient-to-r from-navy/90 from-10% via-navy/65 via-40% to-navy/10 to-70%" />
      <div className="relative flex min-h-[clamp(7.5rem,15vw,12rem)] flex-col justify-between gap-3 p-3 sm:p-5">
        {'to' in back ? (
          <Button asChild variant="outline" className="h-11 w-fit gap-1.5 bg-snow px-3">
            <Link to={back.to}>{backButton}</Link>
          </Button>
        ) : (
          <Button variant="outline" className="h-11 w-fit gap-1.5 bg-snow px-3" onClick={back.onClick}>
            {backButton}
          </Button>
        )}
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div className="min-w-0">
            <h1 className="text-[clamp(1.75rem,4.5vw,3.5rem)] font-bold leading-tight text-snow">{title}</h1>
            {summary && <p className="max-w-xl text-sm text-snow sm:text-base">{summary}</p>}
          </div>
          {children}
        </div>
      </div>
    </header>
  );
}
