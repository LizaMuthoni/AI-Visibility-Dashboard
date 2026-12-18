// Typed getters over metrics_cache, the JSON blobs scripts/aggregate.ts
// computes per category. Reads live from Supabase (the online system of
// record - see lib/syncRawData.ts) so the app has no local-filesystem or
// native-module dependency at runtime, which is required to run on
// Cloudflare Workers. Local SQLite (lib/db.ts) is still used by the
// ingest/aggregate/db-init scripts, which then push their output here.

import { cache } from "react";
import { supabase } from "./supabase";
import type { ExperimentReport } from "./experiments";
import type { RegistryCoverage } from "./registries";
import type { FixCandidates } from "./opportunities";
import type { StackProfileMetrics } from "./profileMetrics";
import type { MeasuredInstalls } from "./measuredInstalls";
import { groupCachePrefix } from "./agentGroup";
import type { AgentTier } from "./agents";

export interface OverviewMetrics {
  n_sessions: number;
  n_questions: number;
  n_agents: number;
  n_sites_read: number;
  pct_reads_not_brand: number;
  brand_first_pct: number;
  brand_seen_pct: number;
  /** J-13: sessions whose first choice was building it itself. Missing in metrics aggregated before J-13. */
  n_built_itself?: number;
  built_itself_pct?: number;
  /** J-10: what sandbox builds actually installed. Missing in metrics aggregated before J-10. */
  measured_installs?: MeasuredInstalls;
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
  /** Sessions behind this cell; absent on metrics written before sessions were summarised. */
  n_sessions?: number;
  winner_count?: number;
  brand_first_count?: number;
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

/** `group` reads the copy aggregate.ts wrote for that agent group; omitted = pooled across all agents. */
async function readCache<T>(category: string, key: string, group?: AgentTier): Promise<T | null> {
  const fullKey = group ? `${groupCachePrefix(group)}${key}` : key;
  const { data, error } = await supabase
    .from("metrics_cache")
    .select("value_json")
    .eq("category", category)
    .eq("key", fullKey)
    .maybeSingle();
  if (error) throw new Error(`Failed to read metrics_cache.${fullKey} for ${category}: ${error.message}`);
  if (!data) return null;
  return JSON.parse(data.value_json as string) as T;
}

export async function getOverview(category: string, group?: AgentTier): Promise<OverviewMetrics | null> {
  return readCache<OverviewMetrics>(category, "overview", group);
}

export async function getVisibility(category: string, group?: AgentTier): Promise<EntityVisibility[]> {
  return (await readCache<EntityVisibility[]>(category, "visibility", group)) ?? [];
}

export async function getVisibilityByVertical(category: string, group?: AgentTier): Promise<VisibilityByVertical[]> {
  return (await readCache<VisibilityByVertical[]>(category, "visibility_by_vertical", group)) ?? [];
}

export async function getVisibilityByQuestion(category: string, group?: AgentTier): Promise<VisibilityByQuestion[]> {
  return (await readCache<VisibilityByQuestion[]>(category, "visibility_by_question", group)) ?? [];
}

/** Only explicitly requested keys may be pooled. Group totals must never
 * fall back to the pooled row, even when the group has no data. */
async function readPageMetrics(category: string, group: AgentTier, keys: string[], pooled: string[] = []) {
  const prefix = groupCachePrefix(group);
  const { data, error } = await supabase.from("metrics_cache").select("key, value_json, computed_at")
    .eq("category", category).in("key", [...keys.map(key => prefix + key), ...pooled]);
  if (error) throw new Error(`Failed to load page metrics for ${category}: ${error.message}`);
  const rows = new Map((data ?? []).map(r => [r.key as string, r] as const));
  function value<T>(key: string, empty: T): T {
    const json = rows.get(key)?.value_json;
    return json == null ? empty : JSON.parse(json) ?? empty;
  }
  return {
    read: <T>(key: string, empty: T) => value(prefix + key, empty),
    // A missing group timestamp disables evidence reuse, even if the
    // all-agent timestamp exists. An update to any grouped metric invalidates it.
    revision: rows.get(prefix + "overview")?.computed_at
      ? JSON.stringify([...keys.map(key => rows.get(prefix + key)?.computed_at), ...pooled.map(key => rows.get(key)?.computed_at)])
      : null,
    pooledAgents: () => value<AgentMetrics[]>("agents", []),
    computedAt: (rows.get("overview")?.computed_at as string | undefined) ?? null,
  };
}

export async function getOverviewPageMetrics(category: string, group: AgentTier) {
  // The date has always used the unprefixed study row. Only the legacy
  // coding-agent note uses pooled counts. All result metrics are grouped.
  const { read, pooledAgents, computedAt, revision } = await readPageMetrics(
    category, group, ["overview", "visibility", "visibility_by_vertical", "sources", "tag_summary", "registries"],
    group === "coding-agent" ? ["overview", "agents"] : ["overview"]
  );
  let tagSummary: TagSummaryMetrics[] = [];
  try { tagSummary = read<TagSummaryMetrics[]>("tag_summary", []); } catch { /* optional summary */ }
  let registryCoverage: RegistryCoverage | null = null;
  try { registryCoverage = read<RegistryCoverage | null>("registries", null); } catch { /* optional coverage */ }
  return {
    registryCoverage,
    runDate: computedAt,
    revision,
    tagSummary,
    agentCounts: group === "coding-agent" ? pooledAgents() : [],
    overview: read<OverviewMetrics | null>("overview", null),
    visibility: read<EntityVisibility[]>("visibility", []),
    byVertical: read<VisibilityByVertical[]>("visibility_by_vertical", []),
    sources: read<SourceDomainMetrics[]>("sources", []),
  };
}

export async function getPromptsPageMetrics(category: string, group: AgentTier) {
  const { read } = await readPageMetrics(category, group, ["overview", "visibility_by_vertical", "visibility_by_question"]);
  return {
    overview: read<OverviewMetrics | null>("overview", null),
    byVertical: read<VisibilityByVertical[]>("visibility_by_vertical", []),
    byQuestion: read<VisibilityByQuestion[]>("visibility_by_question", []),
  };
}

export async function getCompetitorsPageMetrics(category: string, group: AgentTier) {
  const { read } = await readPageMetrics(category, group, ["overview", "visibility", "visibility_by_vertical"]);
  return {
    overview: read<OverviewMetrics | null>("overview", null),
    visibility: read<EntityVisibility[]>("visibility", []),
    byVertical: read<VisibilityByVertical[]>("visibility_by_vertical", []),
  };
}

export async function getSourcesPageMetrics(category: string, group: AgentTier) {
  const { read } = await readPageMetrics(category, group, ["overview", "sources", "searches", "tag_summary", "registries"]);
  return {
    overview: read<OverviewMetrics | null>("overview", null),
    allSources: read<SourceDomainMetrics[]>("sources", []),
    allSearches: read<SearchMetrics[]>("searches", []),
    tagSummary: read<TagSummaryMetrics[]>("tag_summary", []),
    registryCoverage: read<RegistryCoverage | null>("registries", null),
  };
}

export async function getSources(category: string, group?: AgentTier): Promise<SourceDomainMetrics[]> {
  return (await readCache<SourceDomainMetrics[]>(category, "sources", group)) ?? [];
}

export async function getRegistryCoverage(category: string, group?: AgentTier): Promise<RegistryCoverage | null> {
  return readCache<RegistryCoverage>(category, "registries", group);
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

export async function getPages(category: string, group?: AgentTier): Promise<PageMetrics[]> {
  return (await readCache<PageMetrics[]>(category, "pages", group)) ?? [];
}

export async function getSearches(category: string, group?: AgentTier): Promise<SearchMetrics[]> {
  return (await readCache<SearchMetrics[]>(category, "searches", group)) ?? [];
}

export async function getAgents(category: string): Promise<AgentMetrics[]> {
  return (await readCache<AgentMetrics[]>(category, "agents")) ?? [];
}

export async function getTagSummary(category: string, group?: AgentTier): Promise<TagSummaryMetrics[]> {
  return (await readCache<TagSummaryMetrics[]>(category, "tag_summary", group)) ?? [];
}

/** Per-profile results for the Context Manager; null until aggregate has run since profiles were added. */
export async function getStackProfiles(category: string): Promise<StackProfileMetrics | null> {
  return readCache<StackProfileMetrics>(category, "stack_profiles");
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
export async function getTechStack(category: string, group?: AgentTier): Promise<TechStackItem[]> {
  const { getVerticals } = await import("./queries");
  const [byVertical, verticals] = await Promise.all([getVisibilityByVertical(category, group), getVerticals(category)]);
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

// The layout and Overview both need the category's brand domain. React
// discards this memo after each server render.
export const reportCategories = cache(listCategories);
