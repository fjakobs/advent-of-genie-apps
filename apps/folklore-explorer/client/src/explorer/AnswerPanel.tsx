import { Fragment, useEffect, useRef } from 'react';
import { Skeleton } from '@databricks/appkit-ui/react';
import { AlertTriangle, CheckCircle2, CircleDashed, X } from 'lucide-react';
import type { Cluster, Passage, Segment, UniverseEntity } from '../lib/types';
import type { Exchange } from './useAsk';
import { displayName, formatCount, plural } from '../lib/format';
import { starColor } from '../lib/palette';

interface Props {
  thread: Exchange[];
  byId: Map<string, UniverseEntity>;
  clusterById: Map<number, Cluster>;
  onSelectEntity: (id: string) => void;
  onOpenPassage: (p: Passage) => void;
  onClusterClick: (id: number) => void;
  onClose: () => void;
}

const STAGE_TEXT: Record<string, string> = {
  retrieving: 'Searching thousands of source passages…',
  illuminating: 'Illuminating the folklore it touches…',
  composing: 'Composing an answer from the evidence…',
};

const CONFIDENCE = {
  well_supported: { label: 'Well supported by the sources', Icon: CheckCircle2 },
  partial: { label: 'Partly supported — some gaps in the evidence', Icon: CircleDashed },
  insufficient: { label: 'The sources do not answer this well', Icon: AlertTriangle },
} as const;

export function AnswerPanel({ thread, byId, clusterById, onSelectEntity, onOpenPassage, onClusterClick, onClose }: Props) {
  const endRef = useRef<HTMLDivElement>(null);
  const last = thread[thread.length - 1];
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [thread.length, last?.stage]);

  return (
    <aside aria-label="Answers from the archive" className="ivory-panel panel-enter-left pointer-events-auto flex h-full flex-col overflow-hidden rounded-2xl">
      <div className="flex shrink-0 items-center justify-between border-b border-ink-soft px-6 py-3.5">
        <div>
          <div className="text-[12px] font-semibold uppercase tracking-wider text-ink-muted">Ask the archive</div>
          <div className="text-[13px] text-ink-muted">Answers cite Wikipedia and Project Gutenberg passages</div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close answers and clear highlights"
          className="grid size-9 place-items-center rounded-full text-ink transition hover:bg-ivory-deep focus-visible:outline-2"
        >
          <X className="size-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-8" aria-live="polite">
        {thread.map((x, i) => (
          <div key={x.id} ref={i === thread.length - 1 ? endRef : undefined} className={i > 0 ? 'mt-8 border-t border-ink-soft pt-6' : 'pt-5'}>
            <ExchangeView
              exchange={x}
              latest={i === thread.length - 1}
              byId={byId}
              clusterById={clusterById}
              onSelectEntity={onSelectEntity}
              onOpenPassage={onOpenPassage}
              onClusterClick={onClusterClick}
            />
          </div>
        ))}
      </div>
    </aside>
  );
}

function ExchangeView({
  exchange: x,
  latest,
  byId,
  clusterById,
  onSelectEntity,
  onOpenPassage,
  onClusterClick,
}: {
  exchange: Exchange;
  latest: boolean;
  byId: Map<string, UniverseEntity>;
  clusterById: Map<number, Cluster>;
  onSelectEntity: (id: string) => void;
  onOpenPassage: (p: Passage) => void;
  onClusterClick: (id: number) => void;
}) {
  const passageById = new Map(x.passages.map((p) => [p.chunkId, p]));
  const running = x.stage === 'retrieving' || x.stage === 'illuminating' || x.stage === 'composing';

  // Clusters the retrieval touched, by number of entities.
  const clusterCounts = new Map<number, number>();
  for (const r of x.entities) {
    const c = byId.get(r.id)?.clusterId;
    if (c != null) clusterCounts.set(c, (clusterCounts.get(c) ?? 0) + 1);
  }
  const touched = [...clusterCounts.entries()].sort((a, b) => b[1] - a[1]);

  const renderSegments = (segs: Segment[]) =>
    segs.map((s, i) => {
      if (s.kind === 'text') return <Fragment key={i}>{s.text}</Fragment>;
      if (s.kind === 'entity') {
        const known = byId.has(s.entityId);
        return known ? (
          <button key={i} type="button" className="entity-mention" onClick={() => onSelectEntity(s.entityId)}>
            {s.text}
          </button>
        ) : (
          <Fragment key={i}>{s.text}</Fragment>
        );
      }
      const p = passageById.get(s.chunkId);
      return (
        <button
          key={i}
          type="button"
          className="cite-mark"
          aria-label={`Source ${s.n}: ${p?.title ?? 'passage'}`}
          onClick={() => p && onOpenPassage(p)}
        >
          {s.n}
        </button>
      );
    });

  const conf = x.answer ? CONFIDENCE[x.answer.confidence] : null;
  const cited = x.answer ? x.answer.citedChunkIds.map((id) => passageById.get(id)).filter((p): p is Passage => Boolean(p)) : [];

  return (
    <article>
      <h2 className={`editorial-title leading-snug text-ink ${latest ? 'text-[22px]' : 'text-[18px]'}`}>{x.question}</h2>

      {x.entities.length > 0 && (
        <div className="mt-2.5 text-[12.5px] text-ink-muted">
          <span>
            {plural(x.passages.length, 'passage')} retrieved · {plural(x.entities.length, 'entity', 'entities')} illuminated
          </span>
          {touched.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {touched.slice(0, 6).map(([cid, n]) => (
                <button
                  key={cid}
                  type="button"
                  onClick={() => onClusterClick(cid)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-ink-soft px-2.5 py-0.5 text-[12px] text-ink transition hover:bg-ivory-deep"
                >
                  <span className="size-2 rounded-full" style={{ background: starColor(cid, 1) }} aria-hidden="true" />
                  {clusterById.get(cid)?.name ?? 'Cluster'}
                  <span className="font-mono-dm text-[11px] tabular-nums text-ink-muted">{formatCount(n)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {running && (
        <div className="mt-5" role="status">
          <p className="shimmer-text text-[14px] font-medium">{STAGE_TEXT[x.stage]}</p>
          <div className="mt-4 space-y-2.5">
            <Skeleton className="h-4 w-11/12 bg-ivory-deep" />
            <Skeleton className="h-4 w-full bg-ivory-deep" />
            <Skeleton className="h-4 w-4/5 bg-ivory-deep" />
          </div>
        </div>
      )}

      {x.stage === 'error' && (
        <p className="mt-4 rounded-lg bg-ivory-deep px-4 py-3 text-[14px] text-ink" role="alert">
          {x.error}
        </p>
      )}

      {x.answer && conf && (
        <div className="mt-4">
          <div className="confidence inline-flex items-center gap-1.5 text-[12.5px] font-medium" data-level={x.answer.confidence}>
            <conf.Icon className="size-3.5" aria-hidden="true" />
            {conf.label}
          </div>
          {x.answer.sections.map((s, si) => (
            <section key={si} className="mt-4">
              {s.heading && <h3 className="text-[15px] font-bold text-ink">{s.heading}</h3>}
              {s.paragraphs.map((p, pi) => (
                <p key={pi} className="answer-prose mt-1.5 text-[15px] leading-[1.65] text-ink/90">
                  {renderSegments(p)}
                </p>
              ))}
            </section>
          ))}
          {x.answer.caveat && (
            <p className="mt-4 border-l-2 border-gold pl-3 text-[13.5px] italic leading-relaxed text-ink-muted">{x.answer.caveat}</p>
          )}

          {cited.length > 0 && (
            <section className="mt-6" aria-label="Sources cited">
              <h3 className="panel-h">Sources cited</h3>
              <ol className="mt-2 space-y-1">
                {cited.map((p, i) => (
                  <li key={p.chunkId}>
                    <button type="button" onClick={() => onOpenPassage(p)} className="group flex w-full gap-2.5 rounded-md px-1 py-1 text-left hover:bg-ivory-deep">
                      <span className="cite-mark cite-static">{i + 1}</span>
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] font-semibold text-ink group-hover:underline">{p.title ?? p.documentId}</span>
                        <span className="block truncate text-[12px] text-ink-muted">
                          {[p.author, p.year, p.sourceType === 'gutenberg' ? 'Project Gutenberg · Public domain' : 'Wikipedia · CC BY-SA 4.0']
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {x.answer.entityIds.length > 0 && (
            <section className="mt-5" aria-label="Folklore in this answer">
              <h3 className="panel-h">In this answer</h3>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {x.answer.entityIds.map((id) => {
                  const e = byId.get(id);
                  if (!e) return null;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onSelectEntity(id)}
                      className="rounded-full border border-gold bg-ivory px-3 py-1 text-[13px] font-medium text-ink transition hover:bg-ivory-deep"
                    >
                      {displayName(e.name)}
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}
    </article>
  );
}
