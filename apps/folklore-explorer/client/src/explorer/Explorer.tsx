import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Skeleton } from '@databricks/appkit-ui/react';
import { Maximize2, Minus, Plus } from 'lucide-react';
import { useUniverseData } from '../lib/data';
import type { Passage } from '../lib/types';
import { Universe, type Insets, type UniverseHandle } from './Universe';
import { ControlPanel, NO_FILTERS, type Filters } from './ControlPanel';
import { EntityPanel } from './EntityPanel';
import { AnswerPanel } from './AnswerPanel';
import { AskBar } from './AskBar';
import { PassageDialog } from './PassageDialog';
import { SourcesDialog } from './SourcesDialog';
import { useAsk } from './useAsk';
import { TourCard, resolveTour } from './Tour';

const mq = '(max-width: 767px)';
const subscribe = (cb: () => void) => {
  const m = window.matchMedia(mq);
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
};
const useIsMobile = () => useSyncExternalStore(subscribe, () => window.matchMedia(mq).matches, () => false);

export function Explorer() {
  const data = useUniverseData();
  const uni = useRef<UniverseHandle>(null);
  const isMobile = useIsMobile();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [semanticQuery, setSemanticQuery] = useState('');
  const [semanticResults, setSemanticResults] = useState<{ id: string; score: number }[] | null>(null);
  const [answerOpen, setAnswerOpen] = useState(false);
  const [passage, setPassage] = useState<Passage | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const { thread, ask, clear, current } = useAsk();
  const [tourIndex, setTourIndex] = useState<number | null>(null);
  const tour = resolveTour(data.entities);
  const touring = tourIndex != null && tour.length > 0;

  const selected = selectedId ? data.byId.get(selectedId) : undefined;
  const busy = current != null && ['retrieving', 'illuminating', 'composing'].includes(current.stage);

  const select = (id: string | null) => {
    setSelectedId(id);
    if (id) uni.current?.flyToEntity(id);
  };

  const goTour = (i: number) => {
    const stop = tour[i];
    if (!stop) return;
    if (answerOpen) {
      setAnswerOpen(false);
      clear();
    }
    setTourIndex(i);
    // On phones the detail sheet would cover the map, so the tour card carries the stop on its own.
    setSelectedId(isMobile ? null : stop.entity.id);
    uni.current?.flyToEntity(stop.entity.id, 5);
  };
  const endTour = () => {
    setTourIndex(null);
    setSelectedId(null);
    uni.current?.reset();
  };

  const focusCluster = (id: number) => {
    setSelectedId(null);
    uni.current?.flyToCluster(id);
  };

  /* ---- filter / search emphasis ---- */
  const filterMatches = (() => {
    const active = filters.type !== 'all' || filters.place !== 'all' || filters.cluster !== 'all';
    if (!active && !semanticResults) return null;
    const semantic = semanticResults ? new Map(semanticResults.map((r, i) => [r.id, 1 - (i / Math.max(1, semanticResults.length)) * 0.6])) : null;
    const out = new Map<string, number>();
    for (const e of data.entities) {
      if (filters.type !== 'all' && e.type !== filters.type) continue;
      if (filters.place.startsWith('r:') && !e.regions.includes(filters.place.slice(2))) continue;
      if (filters.place.startsWith('c:') && !e.countries.includes(filters.place.slice(2))) continue;
      if (filters.cluster === 'outliers' && e.clusterId != null) continue;
      if (filters.cluster !== 'all' && filters.cluster !== 'outliers' && String(e.clusterId) !== filters.cluster) continue;
      if (semantic && !semantic.has(e.id)) continue;
      out.set(e.id, semantic?.get(e.id) ?? 1);
    }
    return out;
  })();

  /* ---- answer emphasis ---- */
  const answerEmphasis = (() => {
    if (!answerOpen || !current || current.entities.length === 0) return null;
    const scores = current.entities.map((e) => e.score);
    const max = Math.max(...scores);
    const min = Math.min(...scores);
    const m = new Map<string, number>();
    for (const e of current.entities) m.set(e.id, 0.3 + 0.7 * ((e.score - min) / Math.max(1e-6, max - min)));
    for (const id of current.answer?.entityIds ?? []) m.set(id, 1);
    return m;
  })();
  const tourEmphasis = touring ? new Map(tour.map((t, i) => [t.entity.id, i === tourIndex ? 1 : 0.75])) : null;
  const answerIds = new Set(touring ? tour.map((t) => t.entity.id) : answerOpen ? current?.answer?.entityIds ?? [] : []);
  const emphasis = tourEmphasis ?? answerEmphasis ?? filterMatches;

  // Camera follows what the user asked for.
  const filterKey = filterMatches ? [...filterMatches.keys()].sort().join(',') : '';
  const lastFilterKey = useRef('');
  useEffect(() => {
    if (filterKey === lastFilterKey.current) return;
    lastFilterKey.current = filterKey;
    if (filterMatches && filterMatches.size > 0) uni.current?.fitEntities([...filterMatches.keys()]);
  }, [filterKey, filterMatches]);

  const retrievalKey = current ? `${current.id}:${current.entities.length}:${current.answer ? 'a' : ''}` : '';
  const lastRetrievalKey = useRef('');
  useEffect(() => {
    if (retrievalKey === lastRetrievalKey.current) return;
    lastRetrievalKey.current = retrievalKey;
    if (!current || !answerOpen) return;
    const ids = current.answer?.entityIds.length ? current.answer.entityIds : current.entities.slice(0, 12).map((e) => e.id);
    if (ids.length) uni.current?.fitEntities(ids);
  }, [retrievalKey, current, answerOpen]);

  const onAsk = (q: string) => {
    setTourIndex(null);
    setAnswerOpen(true);
    setSelectedId(null);
    void ask(q);
  };
  const closeAnswer = () => {
    setAnswerOpen(false);
    clear();
    uni.current?.reset();
  };

  const tourStep = useRef(goTour);
  const tourEnd = useRef(endTour);
  useEffect(() => {
    tourStep.current = goTour;
    tourEnd.current = endTour;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (passage || aboutOpen) return;
      const inField = e.target instanceof HTMLElement && e.target.closest('input, textarea, [role="combobox"]');
      if (tourIndex != null && !inField) {
        if (e.key === 'ArrowRight') return void tourStep.current(tourIndex + 1);
        if (e.key === 'ArrowLeft') return void tourStep.current(tourIndex - 1);
        if (e.key === 'Escape') return void tourEnd.current();
      }
      if (e.key === 'Escape' && selectedId) setSelectedId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedId, passage, aboutOpen, tourIndex]);

  const showAnswer = answerOpen && thread.length > 0;
  const showEntity = Boolean(selected);
  const insets: Insets = isMobile
    ? { top: 12, left: 0, right: 0, bottom: showEntity || showAnswer ? Math.round(window.innerHeight * 0.6) : touring ? 260 : 150 }
    : { top: 16, left: showAnswer ? 468 : 0, right: showEntity ? 468 : 0, bottom: touring ? 250 : thread.length > 0 && answerOpen ? 110 : 200 };

  const clusterNames = (new Map(data.clusters.map((c) => [c.id, c.name])));

  return (
    <main className="universe-stage relative min-h-0 flex-1 overflow-hidden">
      <h1 className="sr-only">Christmas Folklore Explorer</h1>

      <Universe
        ref={uni}
        entities={data.entities}
        clusters={data.clusters}
        neighbors={data.neighbors}
        selectedId={selectedId}
        emphasis={emphasis}
        answerIds={answerIds}
        insets={insets}
        clusterNames={clusterNames}
        onSelect={select}
        onClusterClick={focusCluster}
      />

      {data.loading && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center" role="status">
          <div className="flex flex-col items-center gap-3">
            <Skeleton className="size-16 rounded-full opacity-25" />
            <p className="shimmer-text-dark text-[15px] font-medium">Charting the universe of folklore…</p>
          </div>
        </div>
      )}
      {data.error && !data.loading && (
        <div className="absolute inset-0 grid place-items-center p-6">
          <div className="glass max-w-md rounded-2xl p-6 text-center" role="alert">
            <p className="text-[16px] font-semibold text-starlight">The universe could not be loaded.</p>
            <p className="mt-1.5 text-[14px] text-starlight-muted">The folklore data is unavailable right now. Please try again in a moment.</p>
            <button type="button" onClick={() => window.location.reload()} className="ask-submit mt-4 rounded-lg px-4 py-2 text-[14px] font-semibold">
              Try again
            </button>
          </div>
        </div>
      )}

      {/* Left: search & filters, or the answer thread */}
      {!data.loading && !data.error && !touring && (!showAnswer || isMobile) && !(isMobile && showEntity) && (
        <div className="pointer-events-none absolute left-3 right-3 top-3 sm:left-4 sm:right-auto sm:top-4">
          <ControlPanel
            entities={data.entities}
            clusters={data.clusters}
            filters={filters}
            onFilters={setFilters}
            matchCount={filterMatches ? filterMatches.size : null}
            semanticQuery={semanticQuery}
            onSemanticQuery={setSemanticQuery}
            onSemanticResults={setSemanticResults}
            onPick={select}
            onStartTour={tour.length > 0 ? () => goTour(0) : undefined}
          />
        </div>
      )}

      {showAnswer && !(isMobile && showEntity) && (
        <div className={isMobile ? 'absolute inset-x-2 bottom-[88px] top-[40%] z-10' : 'absolute bottom-4 left-4 top-4 z-10 w-[440px]'}>
          <AnswerPanel
            thread={thread}
            byId={data.byId}
            clusterById={data.clusterById}
            onSelectEntity={select}
            onOpenPassage={setPassage}
            onClusterClick={focusCluster}
            onClose={closeAnswer}
          />
        </div>
      )}

      {selected && (
        <div className={isMobile ? 'absolute inset-x-2 bottom-2 top-[40%] z-20' : 'absolute bottom-4 right-4 top-4 z-10 w-[440px]'}>
          <EntityPanel
            entity={selected}
            byId={data.byId}
            cluster={selected.clusterId != null ? data.clusterById.get(selected.clusterId) : undefined}
            neighbors={data.neighbors.get(selected.id) ?? []}
            onSelect={select}
            onClusterClick={focusCluster}
            onOpenPassage={setPassage}
            onClose={() => (touring ? endTour() : setSelectedId(null))}
          />
        </div>
      )}

      {/* Bottom: the question bar, centered in the free area */}
      {!data.loading && !data.error && !(isMobile && showEntity) && (
        <div
          className="pointer-events-none absolute bottom-3 flex justify-center sm:bottom-5"
          style={{ left: isMobile ? 8 : insets.left + 24, right: isMobile ? 8 : insets.right + 24 }}
        >
          {touring && tourIndex != null ? (
            <div className="w-full max-w-[540px]">
              <TourCard
                stops={tour}
                index={tourIndex}
                clusterName={(() => {
                  const c = tour[tourIndex]?.entity.clusterId;
                  return c != null ? clusterNames.get(c) : 'Outlier · unclustered';
                })()}
                onGo={goTour}
                onEnd={endTour}
              />
            </div>
          ) : (
            <div className="w-full max-w-[720px]">
              <AskBar busy={busy} hasThread={thread.length > 0 && answerOpen} onAsk={onAsk} />
            </div>
          )}
        </div>
      )}

      {/* Zoom controls + legend (desktop) */}
      {!isMobile && !data.loading && !data.error && (
        <>
          <div className="absolute top-4 flex flex-col gap-1.5" style={{ right: insets.right + 16 }}>
            <button type="button" aria-label="Zoom in" onClick={() => uni.current?.zoomBy(1.6)} className="zoom-btn glass">
              <Plus className="size-4" />
            </button>
            <button type="button" aria-label="Zoom out" onClick={() => uni.current?.zoomBy(1 / 1.6)} className="zoom-btn glass">
              <Minus className="size-4" />
            </button>
            <button type="button" aria-label="Show the whole universe" onClick={() => uni.current?.reset()} className="zoom-btn glass">
              <Maximize2 className="size-4" />
            </button>
          </div>
          {!showAnswer && !touring && (
            <div className="legend absolute bottom-6 left-5 hidden max-w-[260px] text-[12px] leading-relaxed text-starlight-muted xl:block">
              <p>
                <span className="legend-star" aria-hidden="true" /> Brighter star — more documented passages
              </p>
              <p>
                <span className="legend-line" aria-hidden="true" /> Gold dashes — closest in meaning
              </p>
              <button type="button" onClick={() => setAboutOpen(true)} className="mt-1 font-medium text-gold-bright hover:underline">
                How this universe was made · Sources
              </button>
            </div>
          )}
        </>
      )}
      {isMobile && !showEntity && !showAnswer && !data.loading && (
        <button type="button" onClick={() => setAboutOpen(true)} className="absolute bottom-[132px] right-3 text-[12px] font-medium text-gold-bright underline">
          Sources
        </button>
      )}

      <PassageDialog passage={passage} onClose={() => setPassage(null)} />
      <SourcesDialog open={aboutOpen} onOpenChange={setAboutOpen} />
    </main>
  );
}
