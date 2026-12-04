// Shape of public/graph.json ("ontology-cube/graph@1"), a snapshot of the
// ontology. Performance is relative tiers only.

export type Status = 'hub' | 'covered' | 'thin' | 'orphan';
export type Perf = 'top10' | 'top25' | 'active' | 'seen' | 'none';
export type SiteKey = 'travelmemo' | 'reisememo';
export type SiteMode = SiteKey | 'both';

export interface SiteStats {
  status: Status;
  posts: number;
  subtree: number;
  perf: Perf;
  /** How often AI agents fetched the entity, last 30 days: a log weight 0..1, never a count. */
  ai?: number;
}

export interface GraphNode {
  key: string;
  id: string;
  class: string;
  type: string;
  label: { en: string; de: string };
  wikidata: string | null;
  source: string;
  depth: number;
  geo: { lat: number; lon: number } | null;
  route: string[] | null;
  sites: Partial<Record<SiteKey, SiteStats>>;
}

export interface GraphEdge {
  from: string;
  to: string;
  rel: 'parent' | 'itinerary' | 'provider';
}

export interface GraphPost {
  site: SiteKey;
  id: number;
  url: string;
  entities: string[];
  cluster: string;
  perf: Perf;
  /** The translation on the other blog, "{site}:{id}", when there is one. */
  pair?: string;
  /** Where the article's own photos were taken (median GPS, ~1 km), when they carry GPS. */
  geo?: { lat: number; lon: number };
}

export interface SiteMeta {
  key: SiteKey;
  name: string;
  language: string;
  url: string;
  posts: number;
  entities: number;
}

export interface Graph {
  schema: string;
  sites: SiteMeta[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  posts: GraphPost[];
  /**
   * The topic wheel's families from entity-map (#94), in wheel order, with each
   * one's share of AI fetches (raw fetches summed before any log step) when AI
   * was measured. Absent in older snapshots.
   */
  wheel?: { families: { name: string; topics: string[]; share?: number }[] };
  /** public/system.json, attached by the app when it loads; absent offline. */
  system?: SystemNumbers | null;
}

/** public/system.json ("ontology-cube/system@1"): output counts, consumer weights 0..1. */
export interface SystemNumbers {
  as_of: string;
  window_days: number;
  outputs: Record<string, number>;
  consumers: Record<string, number>;
  /** Per consumer, `share_site`'s share of its volume, 0..1. */
  share?: Record<string, number>;
  share_site?: string;
  /** Per output, how often AI crawlers fetched it, as a log weight 0..1. JSON-LD has none. */
  retrievals?: Record<string, number>;
  /** Each search engine's share of all measured search clicks, 0..1 (#35). Absent in older files: Google only. */
  search_split?: Record<string, number>;
  /**
   * AI-crawler requests per bucket (pages, ontology, okf, llms, entitymap), both blogs pooled,
   * images excluded, as whole percents; 0.5 marks a positive share below 1% (entity-map#563).
   * Absent in older files and on an empty window.
   */
  retrieval_share?: Record<string, number>;
}
