// Typed getters over metrics_cache, the JSON blobs scripts/aggregate.ts
// computes per category. The app reads these instead of recomputing metrics
// on every request.

import { db } from "./db";

export interface OverviewMetrics {
  n_sessions: number;
  n_questions: number;
  n_agents: number;
  n_sites_read: number;
  pct_reads_not_brand: number;
  brand_first_pct: number;
  brand_seen_pct: number;
  brand_entity_id: string | null;
  brand_name: string;
}

export interface EntityVisibility {
  entity_id: string;
  name: string;
  role: "brand" | "competitor";
  n_first: number;
  n_seen: number;
  first_pct: number;
  seen_pct: number;
  sov_pct: number;
}

export interface VisibilityByVertical {
  vertical: string;
  n_sessions: number;
  entities: EntityVisibility[];
  brand_rank: number | null;
  label: string;
}

export interface QuestionPhrasingResult {
  session_id: string;
  winner: string | null;
  brand_position: number | null;
}

export interface VisibilityByQuestion {
  question_id: string;
  vertical: string | null;
  phrasings: Record<string, QuestionPhrasingResult | null>;
}

export interface SourceDomainMetrics {
  domain: string;
  pct_sessions: number;
  n_pages: number;
  top_pages: { path: string; count: number }[];
  tag: string;
  label: string | null;
  entity_id: string | null;
  entity_name: string | null;
  pct_cited: number;
}

export interface PageMetrics {
  url: string;
  domain: string | null;
  n_sessions: number;
  winners: { name: string; count: number }[];
}

export interface SearchMetrics {
  query: string;
  count: number;
}

export interface AgentMetrics {
  agent: string;
  count: number;
}

export interface TagSummaryMetrics {
  tag: string;
  n_sessions: number;
  pct_sessions: number;
}

function readCache<T>(category: string, key: string): T | null {
  const row = db
    .prepare(`SELECT value_json FROM metrics_cache WHERE category = ? AND key = ?`)
    .get(category, key) as { value_json: string } | undefined;
  if (!row) return null;
  return JSON.parse(row.value_json) as T;
}

export function getOverview(category: string): OverviewMetrics | null {
  return readCache<OverviewMetrics>(category, "overview");
}

export function getVisibility(category: string): EntityVisibility[] {
  return readCache<EntityVisibility[]>(category, "visibility") ?? [];
}

export function getVisibilityByVertical(category: string): VisibilityByVertical[] {
  return readCache<VisibilityByVertical[]>(category, "visibility_by_vertical") ?? [];
}

export function getVisibilityByQuestion(category: string): VisibilityByQuestion[] {
  return readCache<VisibilityByQuestion[]>(category, "visibility_by_question") ?? [];
}

export function getSources(category: string): SourceDomainMetrics[] {
  return readCache<SourceDomainMetrics[]>(category, "sources") ?? [];
}

export function getPages(category: string): PageMetrics[] {
  return readCache<PageMetrics[]>(category, "pages") ?? [];
}

export function getSearches(category: string): SearchMetrics[] {
  return readCache<SearchMetrics[]>(category, "searches") ?? [];
}

export function getAgents(category: string): AgentMetrics[] {
  return readCache<AgentMetrics[]>(category, "agents") ?? [];
}

export function getTagSummary(category: string): TagSummaryMetrics[] {
  return readCache<TagSummaryMetrics[]>(category, "tag_summary") ?? [];
}

export function listCategories(): { slug: string; brand: string; brand_domain: string }[] {
  return db
    .prepare(`SELECT slug, brand, brand_domain FROM categories ORDER BY slug`)
    .all() as { slug: string; brand: string; brand_domain: string }[];
}
