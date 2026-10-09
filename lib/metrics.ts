// Typed getters over metrics_cache, the JSON blobs scripts/aggregate.ts
// computes per category. Reads live from Supabase (the online system of
// record - see lib/syncRawData.ts) so the app has no local-filesystem or
// native-module dependency at runtime, which is required to run on
// Cloudflare Workers. Local SQLite (lib/db.ts) is still used by the
// ingest/aggregate/db-init scripts, which then push their output here.

import { supabase } from "./supabase";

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

async function readCache<T>(category: string, key: string): Promise<T | null> {
  const { data, error } = await supabase
    .from("metrics_cache")
    .select("value_json")
    .eq("category", category)
    .eq("key", key)
    .maybeSingle();
  if (error) throw new Error(`Failed to read metrics_cache.${key} for ${category}: ${error.message}`);
  if (!data) return null;
  return JSON.parse(data.value_json as string) as T;
}

export async function getOverview(category: string): Promise<OverviewMetrics | null> {
  return readCache<OverviewMetrics>(category, "overview");
}

export async function getVisibility(category: string): Promise<EntityVisibility[]> {
  return (await readCache<EntityVisibility[]>(category, "visibility")) ?? [];
}

export async function getVisibilityByVertical(category: string): Promise<VisibilityByVertical[]> {
  return (await readCache<VisibilityByVertical[]>(category, "visibility_by_vertical")) ?? [];
}

export async function getVisibilityByQuestion(category: string): Promise<VisibilityByQuestion[]> {
  return (await readCache<VisibilityByQuestion[]>(category, "visibility_by_question")) ?? [];
}

export async function getSources(category: string): Promise<SourceDomainMetrics[]> {
  return (await readCache<SourceDomainMetrics[]>(category, "sources")) ?? [];
}

export async function getPages(category: string): Promise<PageMetrics[]> {
  return (await readCache<PageMetrics[]>(category, "pages")) ?? [];
}

export async function getSearches(category: string): Promise<SearchMetrics[]> {
  return (await readCache<SearchMetrics[]>(category, "searches")) ?? [];
}

export async function getAgents(category: string): Promise<AgentMetrics[]> {
  return (await readCache<AgentMetrics[]>(category, "agents")) ?? [];
}

export async function getTagSummary(category: string): Promise<TagSummaryMetrics[]> {
  return (await readCache<TagSummaryMetrics[]>(category, "tag_summary")) ?? [];
}

export async function listCategories(): Promise<{ slug: string; brand: string; brand_domain: string }[]> {
  const { data, error } = await supabase
    .from("categories")
    .select("slug, brand, brand_domain")
    .order("slug", { ascending: true });
  if (error) throw new Error(`Failed to list categories: ${error.message}`);
  return data ?? [];
}
