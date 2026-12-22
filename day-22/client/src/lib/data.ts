import { useAnalyticsQuery } from '@databricks/appkit-ui/react';
import { illustrationFor } from './illustrations';
import type { Cluster, Neighbor, Passage, UniverseEntity } from './types';

type Scalar = string | number | boolean | null | undefined;

export const str = (v: Scalar): string | null => (v == null || v === '' ? null : String(v));
export const num = (v: Scalar): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const bool = (v: Scalar) => v === true || v === 'true';
const jsonList = (v: Scalar): string[] => {
  if (typeof v !== 'string' || !v) return [];
  try {
    const parsed: unknown = JSON.parse(v);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string' && x.length > 0) : [];
  } catch {
    return [];
  }
};

interface UniverseRow {
  entity_id: string;
  name: string | null;
  aliases_json: string | null;
  entity_type: string | null;
  short_description: string | null;
  detailed_description: string | null;
  countries_json: string | null;
  regions_json: string | null;
  latitude: number | null;
  longitude: number | null;
  historical_period: string | null;
  wikidata_id: string | null;
  x: number | null;
  y: number | null;
  cluster_id: number | null;
  is_outlier: Scalar;
  source_count: number | null;
}

function toEntity(r: UniverseRow): UniverseEntity {
  const id = r.entity_id;
  return {
    id,
    name: r.name ?? '',
    aliases: jsonList(r.aliases_json),
    type: r.entity_type ?? 'tradition',
    short: str(r.short_description),
    detail: str(r.detailed_description),
    countries: jsonList(r.countries_json),
    regions: jsonList(r.regions_json),
    lat: num(r.latitude),
    lon: num(r.longitude),
    period: str(r.historical_period),
    wikidataId: str(r.wikidata_id),
    x: num(r.x) ?? 0.5,
    y: num(r.y) ?? 0.5,
    clusterId: num(r.cluster_id),
    isOutlier: bool(r.is_outlier),
    sourceCount: num(r.source_count) ?? 0,
    image: illustrationFor(id),
  };
}

export interface PassageRow {
  chunk_id: string;
  document_id: string;
  text: string | null;
  section_title: string | null;
  title: string | null;
  author: string | null;
  chunk_url?: string | null;
  source_url: string | null;
  source_type: string | null;
  license: string | null;
  attribution: string | null;
  publication_year: number | null;
}

export function toPassage(r: PassageRow): Passage {
  return {
    chunkId: r.chunk_id,
    documentId: r.document_id,
    text: r.text ?? '',
    section: str(r.section_title),
    title: str(r.title),
    author: str(r.author),
    url: str(r.chunk_url) ?? str(r.source_url),
    sourceType: str(r.source_type),
    license: str(r.license),
    attribution: str(r.attribution),
    year: num(r.publication_year),
  };
}

export interface UniverseData {
  entities: UniverseEntity[];
  byId: Map<string, UniverseEntity>;
  clusters: Cluster[];
  clusterById: Map<number, Cluster>;
  neighbors: Map<string, Neighbor[]>;
  loading: boolean;
  error: string | null;
}

export function useUniverseData(): UniverseData {
  const u = useAnalyticsQuery('universe', {});
  const c = useAnalyticsQuery('clusters', {});
  const n = useAnalyticsQuery('neighbors', {});

  const entities = (u.data ?? []).map(toEntity);
  const byId = new Map(entities.map((e) => [e.id, e]));
  const clusters: Cluster[] = (c.data ?? []).map((r) => ({
    id: num(r.cluster_id) ?? 0,
    name: r.name,
    description: str(r.description),
    size: num(r.entity_count) ?? 0,
    cx: num(r.centroid_x) ?? 0.5,
    cy: num(r.centroid_y) ?? 0.5,
  }));
  const clusterById = new Map(clusters.map((cl) => [cl.id, cl]));
  const neighbors = new Map<string, Neighbor[]>();
  for (const r of n.data ?? []) {
    const list = neighbors.get(r.entity_id) ?? [];
    list.push({ id: r.neighbor_entity_id, similarity: num(r.similarity) ?? 0, rank: num(r.rank) ?? 0 });
    neighbors.set(r.entity_id, list);
  }
  for (const list of neighbors.values()) list.sort((a, b) => a.rank - b.rank);
  return {
    entities,
    byId,
    clusters,
    clusterById,
    neighbors,
    loading: u.loading || c.loading || n.loading || (!u.data && !u.error),
    error: u.error ?? c.error ?? n.error,
  };
}
