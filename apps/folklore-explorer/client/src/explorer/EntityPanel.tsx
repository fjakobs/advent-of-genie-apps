import type { CSSProperties } from 'react';
import { Skeleton, useAnalyticsQuery } from '@databricks/appkit-ui/react';
import { sql } from '@databricks/appkit-ui/js';
import { ArrowUpRight, BookOpen, Sparkles, X } from 'lucide-react';
import type { Cluster, Neighbor, Passage, UniverseEntity } from '../lib/types';
import { num, toPassage } from '../lib/data';
import { displayName, formatCount, formatSimilarity, plural, typeLabel } from '../lib/format';
import { starColor } from '../lib/palette';

const cssVar = (name: `--${string}`, value: string): CSSProperties => Object.fromEntries([[name, value]]);

interface Props {
  entity: UniverseEntity;
  byId: Map<string, UniverseEntity>;
  cluster: Cluster | undefined;
  neighbors: Neighbor[];
  onSelect: (id: string) => void;
  onClusterClick: (id: number) => void;
  onOpenPassage: (p: Passage) => void;
  onClose: () => void;
}

export function EntityPanel({ entity, byId, cluster, neighbors, onSelect, onClusterClick, onOpenPassage, onClose }: Props) {
  const params = { entityId: sql.string(entity.id) };
  const passagesQ = useAnalyticsQuery('entity_passages', params);
  const comentionsQ = useAnalyticsQuery('entity_comentions', params);

  const passages = (passagesQ.data ?? []).map(toPassage);
  const comentions = (comentionsQ.data ?? []).flatMap((r) => {
    const e = byId.get(r.entity_id);
    return e ? [{ e, shared: num(r.shared_passages) ?? 0 }] : [];
  });
  const places = [...entity.countries, ...entity.regions.filter((r) => !entity.countries.includes(r))];

  return (
    <aside
      key={entity.id}
      aria-label={`${entity.name} details`}
      className="ivory-panel panel-enter pointer-events-auto flex h-full flex-col overflow-hidden rounded-2xl"
    >
      <div className="relative shrink-0">
        {entity.image ? (
          <div className="relative h-56 w-full overflow-hidden bg-ivory-deep sm:h-64">
            <img src={entity.image} alt={`Storybook illustration of ${entity.name}`} className="h-full w-full object-cover object-top" />
            <div className="portrait-fade absolute inset-x-0 bottom-0 h-20" />
          </div>
        ) : (
          <div className="emblem relative flex h-32 items-end px-6 pb-3" style={cssVar('--emblem', starColor(entity.clusterId, 1))}>
            <span aria-hidden="true" className="emblem-mark">
              {displayName(entity.name).charAt(0)}
            </span>
          </div>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close details"
          className="absolute right-3 top-3 grid size-9 place-items-center rounded-full bg-ivory/90 text-ink shadow-sm transition hover:bg-ivory focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          <X className="size-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-8">
        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] font-medium uppercase tracking-wider text-ink-muted">
          <span>{typeLabel(entity.type)}</span>
          {entity.period && (
            <>
              <span aria-hidden="true">·</span>
              <span className="normal-case tracking-normal">{entity.period}</span>
            </>
          )}
        </div>
        <h2 className="editorial-title mt-1 text-[30px] leading-[1.08] text-ink">{displayName(entity.name)}</h2>
        {entity.aliases.length > 0 && (
          <p className="mt-1.5 text-[13px] text-ink-muted">Also known as {entity.aliases.slice(0, 6).join(', ')}</p>
        )}

        <div className="mt-3 flex flex-wrap gap-2">
          {cluster ? (
            <button
              type="button"
              onClick={() => onClusterClick(cluster.id)}
              className="chip-cluster inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold"
              style={cssVar('--chip', starColor(cluster.id, 1))}
            >
              <span className="size-2 rounded-full" style={{ background: starColor(cluster.id, 1) }} aria-hidden="true" />
              {cluster.name}
            </button>
          ) : (
            <span className="rounded-full border border-ink-soft px-3 py-1 text-[12px] font-medium text-ink-muted">
              Outlier · fits no single theme
            </span>
          )}
          <span className="rounded-full border border-ink-soft px-3 py-1 text-[12px] font-medium text-ink-muted">
            {plural(entity.sourceCount, 'documented passage')}
          </span>
        </div>

        {entity.short && <p className="mt-5 text-[17px] font-medium leading-relaxed text-ink">{entity.short}</p>}
        {entity.detail && entity.detail !== entity.short && (
          <p className="mt-3 text-[15px] leading-relaxed text-ink/85">{entity.detail}</p>
        )}
        <p className="mt-2 text-[11px] text-ink-muted">Summary generated from the source texts below.</p>

        {places.length > 0 && (
          <section className="mt-6" aria-labelledby="places-h">
            <h3 id="places-h" className="panel-h">
              Where it is found
            </h3>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {places.slice(0, 14).map((p) => (
                <span key={p} className="rounded-md bg-ivory-deep px-2 py-1 text-[12.5px] text-ink">
                  {p}
                </span>
              ))}
            </div>
          </section>
        )}

        <section className="mt-7" aria-labelledby="neighbors-h">
          <h3 id="neighbors-h" className="panel-h flex items-center gap-1.5">
            <Sparkles className="size-3.5" aria-hidden="true" /> Closest in meaning
          </h3>
          <p className="mt-1 text-[12.5px] leading-snug text-ink-muted">
            Semantic similarity of their descriptions — shown as gold lines in the universe. Not proof of a historical link.
          </p>
          <ul className="mt-3 space-y-0.5">
            {neighbors.slice(0, 8).map((n) => {
              const e = byId.get(n.id);
              if (!e) return null;
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(n.id)}
                    className="group flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left transition hover:bg-ivory-deep focus-visible:outline-2"
                  >
                    <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-ink group-hover:underline">{displayName(e.name)}</span>
                    <span className="sim-track h-1.5 w-16 shrink-0 overflow-hidden rounded-full" aria-hidden="true">
                      <span className="sim-fill block h-full rounded-full" style={{ width: `${Math.max(8, ((n.similarity - 0.5) / 0.42) * 100)}%` }} />
                    </span>
                    <span className="w-10 shrink-0 text-right font-mono-dm text-[12px] tabular-nums text-ink-muted">{formatSimilarity(n.similarity)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="mt-7" aria-labelledby="co-h">
          <h3 id="co-h" className="panel-h flex items-center gap-1.5">
            <BookOpen className="size-3.5" aria-hidden="true" /> Named together in the sources
          </h3>
          <p className="mt-1 text-[12.5px] leading-snug text-ink-muted">
            Entities mentioned in the same historical passages — a documented textual connection.
          </p>
          {comentionsQ.loading ? (
            <div className="mt-3 space-y-2">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-6 w-full bg-ivory-deep" />
              ))}
            </div>
          ) : comentionsQ.error ? (
            <p className="mt-3 text-[13px] text-ink-muted">Could not load co-mentions right now.</p>
          ) : comentions.length === 0 ? (
            <p className="mt-3 text-[13px] text-ink-muted">No other entities are named alongside it in the collected sources.</p>
          ) : (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {comentions.map(({ e, shared }) => (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => onSelect(e.id)}
                  className="rounded-full border border-ink-soft px-3 py-1 text-[13px] text-ink transition hover:border-gold hover:bg-ivory-deep"
                >
                  {displayName(e.name)}
                  <span className="ml-1.5 font-mono-dm text-[11px] tabular-nums text-ink-muted">{formatCount(shared)}</span>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="mt-7" aria-labelledby="src-h">
          <h3 id="src-h" className="panel-h">
            From the sources
          </h3>
          {passagesQ.loading ? (
            <div className="mt-3 space-y-3">
              {[0, 1].map((i) => (
                <Skeleton key={i} className="h-24 w-full bg-ivory-deep" />
              ))}
            </div>
          ) : passagesQ.error ? (
            <p className="mt-3 text-[13px] text-ink-muted">Could not load source passages right now.</p>
          ) : passages.length === 0 ? (
            <p className="mt-3 text-[13px] text-ink-muted">No source passages are linked to this entity yet.</p>
          ) : (
            <ul className="mt-2 divide-y divide-ink-soft">
              {passages.map((p) => (
                <li key={p.chunkId} className="py-3">
                  <button type="button" onClick={() => onOpenPassage(p)} className="group block w-full text-left">
                    <div className="text-[13px] font-semibold text-ink group-hover:underline">{p.title ?? p.documentId}</div>
                    <div className="text-[12px] text-ink-muted">
                      {[p.author, p.year, p.sourceType === 'gutenberg' ? 'Project Gutenberg' : 'Wikipedia'].filter(Boolean).join(' · ')}
                      {p.section ? ` — ${p.section.slice(0, 60)}` : ''}
                    </div>
                    <p className="passage-excerpt mt-1.5 line-clamp-4 text-[13.5px] leading-relaxed text-ink/80">{p.text}</p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {entity.wikidataId && (
          <a
            href={`https://www.wikidata.org/wiki/${encodeURIComponent(entity.wikidataId)}`}
            target="_blank"
            rel="noreferrer"
            className="mt-6 inline-flex items-center gap-1 text-[12.5px] font-medium text-gold-dark hover:underline"
          >
            Wikidata {entity.wikidataId} <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </a>
        )}
      </div>
    </aside>
  );
}
