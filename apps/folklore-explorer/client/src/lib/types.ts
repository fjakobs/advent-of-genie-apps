// Shapes the explorer works with, read from main.christmas_folklore.

/** One folklore entity placed in the semantic universe (172 rows). */
export interface UniverseEntity {
  id: string;
  name: string;
  /** Alternative names, possibly empty. */
  aliases: string[];
  /** festival, tradition, character, symbol, food, figure, legend, music, event, ritual. */
  type: string;
  short: string | null;
  detail: string | null;
  countries: string[];
  regions: string[];
  lat: number | null;
  lon: number | null;
  period: string | null;
  wikidataId: string | null;
  /** UMAP coordinates normalized to [0,1]. */
  x: number;
  y: number;
  /** Cluster id; null for outliers (HDBSCAN noise). */
  clusterId: number | null;
  isOutlier: boolean;
  /** Number of documented source passages; drives star brightness. */
  sourceCount: number;
  /** Path of the pre-generated illustration, when one exists. */
  image: string | null;
}

/** One discovered thematic cluster (14 rows). */
export interface Cluster {
  id: number;
  name: string;
  description: string | null;
  size: number;
  cx: number;
  cy: number;
}

/** Top-10 semantic neighbor pair. similarity is cosine, 0.53–0.91. */
export interface Neighbor {
  id: string;
  similarity: number;
  rank: number;
}

/** A source passage with its publication. */
export interface Passage {
  chunkId: string;
  documentId: string;
  text: string;
  section: string | null;
  title: string | null;
  author: string | null;
  url: string | null;
  sourceType: string | null;
  license: string | null;
  attribution: string | null;
  year: number | null;
  score?: number;
  entityIds?: string[];
}

export interface RetrievedEntity {
  id: string;
  score: number;
  via: 'index' | 'passage' | 'both';
  passageCount: number;
}

export type Segment =
  | { kind: 'text'; text: string }
  | { kind: 'cite'; chunkId: string; n: number }
  | { kind: 'entity'; entityId: string; text: string };

export interface Answer {
  confidence: 'well_supported' | 'partial' | 'insufficient';
  caveat: string | null;
  sections: { heading: string; paragraphs: Segment[][] }[];
  citedChunkIds: string[];
  entityIds: string[];
  plainText: string;
}
