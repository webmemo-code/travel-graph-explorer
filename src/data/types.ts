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
  /** The nightly check of each article's OKF document (entity-map#646). Absent in older snapshots. */
  okf_coverage?: OkfCoverage;
}

/** One blog's OKF check in the snapshot: counts only, never article IDs. */
export interface OkfCoverage {
  /** Date of this export's check, YYYY-MM-DD. */
  as_of: string;
  /** Date of the last check that reached every article; null when none is known. */
  last_complete: string | null;
  expected: number;
  checked: number;
  confirmed: number;
  /** Articles whose document could not be fetched: the check could not tell. */
  failed: number;
  /** Articles checked and found to have no OKF document. */
  no_document: number;
  with_gps: number;
  /** Confirmed documents without a public position; says nothing about why. */
  no_public_gps: number;
  excluded: number;
  incomplete: boolean;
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
  /**
   * Each assistant's share of observed AI-referred article requests on covered days, both blogs
   * pooled, whole percents (0.5 = below 1%), largest first, `others` last (entity-map#572).
   * Absent until enough days and requests were counted.
   */
  ai_referral_share?: Record<string, number>;
}

/** One comparison in changes.json: done, too little history yet, or not possible in this build. */
export type ChangeState =
  | { state: 'ok'; since: string }
  /** `available`: the first date with enough history; null while no complete snapshot exists. */
  | { state: 'short'; available: string | null }
  | { state: 'unavailable' };

/** One blog's changes to an entity since its baseline (#231). */
export interface SiteChange {
  added: number;
  removed: number;
  /** Articles the entity had at both dates whose translation link changed. */
  links: number;
  /** [from, to]; null where the blog had, or has, no entry for the entity: not an orphan. */
  status?: [Status | null, Status | null];
}

export type EntityChange = Partial<Record<SiteKey, SiteChange>> & {
  /** Not in the ontology at the shared baseline. */
  isNew?: true;
  /** Under other parents than at the shared baseline. */
  parents?: true;
};

/** changes.json ("ontology-cube/changes@1"), written by scripts/build-changes.mjs. */
export interface Changes {
  schema: string;
  days: number;
  sites: Record<SiteKey, ChangeState>;
  /** The comparison of what both blogs share: the entities themselves and their parents. */
  shared: ChangeState;
  /** Only entities that changed. */
  entities: Record<string, EntityChange>;
  /** Entities no longer in the ontology. */
  removed: { key: string; label: { en: string; de: string } }[];
}
