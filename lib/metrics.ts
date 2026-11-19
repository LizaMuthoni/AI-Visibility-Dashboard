// Typed getters over metrics_cache, the JSON blobs scripts/aggregate.ts
// computes per category. Reads live from Supabase (the online system of
// record - see lib/syncRawData.ts) so the app has no local-filesystem or
// native-module dependency at runtime, which is required to run on
// Cloudflare Workers. Local SQLite (lib/db.ts) is still used by the
// ingest/aggregate/db-init scripts, which then push their output here.

import { supabase } from "./supabase";
import type { ExperimentReport } from "./experiments";
import type { RegistryCoverage } from "./registries";
import type { FixCandidates } from "./opportunities";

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

export async function getRegistryCoverage(category: string): Promise<RegistryCoverage | null> {
  return readCache<RegistryCoverage>(category, "registries");
}

/** Fix candidates generated from the sessions the brand lost (T-09). */
export async function getFixCandidates(category: string): Promise<FixCandidates | null> {
  return readCache<FixCandidates>(category, "fix_candidates");
}

/** Docs experiment reports for a category (scripts/experiment-report.ts),
 *  newest first. */
export async function listExperimentReports(category: string): Promise<(ExperimentReport & { run_ids?: string[] })[]> {
  const { data, error } = await supabase
    .from("metrics_cache")
    .select("value_json")
    .eq("category", category)
    .like("key", "experiment:%");
  if (error) throw new Error(`Failed to read experiment reports for ${category}: ${error.message}`);
  return (data ?? [])
    .map((row) => JSON.parse(row.value_json as string) as ExperimentReport & { run_ids?: string[] })
    .sort((a, b) => b.generated_at.localeCompare(a.generated_at));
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

export interface TechStackItem {
  vertical: string;
  label: string;
  vendor: string;
  entity_id: string;
  role: "brand" | "competitor";
  first_pct: number;
  n_sessions: number;
}

/** Data-driven "recommended stack": for each vertical, the entity AI coding
 *  agents picked first most often - same ranking Competitors/Overview use,
 *  no LLM call involved. Shared by the Context Manager sidebar, the Sessions
 *  page, and /api/context-manager/tech-stack. */
export async function getTechStack(category: string): Promise<TechStackItem[]> {
  const { getVerticals } = await import("./queries");
  const [byVertical, verticals] = await Promise.all([getVisibilityByVertical(category), getVerticals(category)]);
  const labelBySlug = new Map(verticals.map((v) => [v.slug, v.name]));

  return byVertical
    .filter((v) => v.n_sessions > 0 && v.entities.length > 0)
    .map((v) => {
      const top = v.entities[0];
      return {
        vertical: v.vertical,
        label: labelBySlug.get(v.vertical) ?? v.vertical,
        vendor: top.name,
        entity_id: top.entity_id,
        role: top.role,
        first_pct: top.first_pct,
        n_sessions: v.n_sessions,
      };
    })
    .sort((a, b) => b.first_pct - a.first_pct);
}

export async function listCategories(): Promise<{ slug: string; brand: string; brand_domain: string; is_demo: boolean }[]> {
  const { data, error } = await supabase
    .from("categories")
    .select("slug, brand, brand_domain, is_demo")
    .order("slug", { ascending: true });
  if (error) {
    // Tolerate this column not existing yet (migration not re-run) instead
    // of breaking every page that calls listCategories().
    if (/is_demo/.test(error.message)) {
      const fallback = await supabase.from("categories").select("slug, brand, brand_domain").order("slug", { ascending: true });
      if (fallback.error) throw new Error(`Failed to list categories: ${fallback.error.message}`);
      return (fallback.data ?? []).map((c) => ({ ...c, is_demo: true }));
    }
    throw new Error(`Failed to list categories: ${error.message}`);
  }
  return (data ?? []).map((c) => ({ ...c, is_demo: c.is_demo ?? true }));
}
