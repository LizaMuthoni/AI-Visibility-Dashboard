// Supabase client for syncing metrics_cache to remote database
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceRoleKey) {
  throw new Error(
    "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment"
  );
}

export const supabase = createClient(supabaseUrl, supabaseServiceRoleKey);

/**
 * Syncs a metrics_cache entry to Supabase.
 * Creates or updates the row in the metrics_cache table.
 */
export async function syncMetricToSupabase(
  category: string,
  key: string,
  value: unknown
): Promise<void> {
  const { error } = await supabase.from("metrics_cache").upsert(
    {
      category,
      key,
      value_json: JSON.stringify(value),
      computed_at: new Date().toISOString(),
    },
    { onConflict: "category,key" }
  );

  if (error) {
    throw new Error(
      `Failed to sync metric ${key} for ${category}: ${error.message}`
    );
  }
}

/**
 * Syncs all metrics for a category to Supabase at once.
 */
export async function syncAllMetricsToSupabase(
  category: string,
  metrics: Record<string, unknown>
): Promise<void> {
  const rows = Object.entries(metrics).map(([key, value]) => ({
    category,
    key,
    value_json: JSON.stringify(value),
    computed_at: new Date().toISOString(),
  }));

  const { error } = await supabase
    .from("metrics_cache")
    .upsert(rows, { onConflict: "category,key" });

  if (error) {
    throw new Error(
      `Failed to sync metrics for ${category}: ${error.message}`
    );
  }
}

// ---------------------------------------------------------------------------
// Raw data mirror - categories/entities/sessions/mentions/sources. Called
// from scripts/ingest.ts right after the local SQLite ingest completes, so
// Supabase becomes a live mirror of every session, not just the aggregated
// metrics_cache. Wipes and re-inserts per category (small volumes; simplest
// way to stay consistent with re-ingests, which also re-derive everything).
// ---------------------------------------------------------------------------

export interface SupabaseCategoryRow {
  slug: string;
  brand: string;
  brand_domain: string;
  config_json: string;
}
export interface SupabaseEntityRow {
  id: string;
  category: string;
  name: string;
  role: string;
  domains_json: string;
  aliases_json: string;
}
export interface SupabaseSessionRow {
  session_id: string;
  category: string;
  vertical: string;
  question_id: string;
  phrasing_id: string;
  agent: string;
  model: string;
  prompt: string;
  asked_at: string;
  answer_summary: string | null;
  plan_text: string | null;
  runner: string;
  raw_json: string;
}
export interface SupabaseMentionRow {
  session_id: string;
  category: string;
  entity_id: string | null;
  raw_name: string;
  position: number;
  framing: string;
  reason: string | null;
  install_snippet: string | null;
}
export interface SupabaseSourceRow {
  session_id: string;
  category: string;
  seq: number;
  kind: string;
  url: string;
  domain: string | null;
  path: string | null;
  query: string | null;
  title: string | null;
  used_for: string | null;
  cited_in_answer: boolean;
}

export async function syncCategoryDataToSupabase(data: {
  category: SupabaseCategoryRow;
  entities: SupabaseEntityRow[];
  sessions: SupabaseSessionRow[];
  mentions: SupabaseMentionRow[];
  sources: SupabaseSourceRow[];
}): Promise<void> {
  const { category, entities, sessions, mentions, sources } = data;

  const { error: catErr } = await supabase.from("categories").upsert(category, { onConflict: "slug" });
  if (catErr) throw new Error(`Failed to sync category ${category.slug}: ${catErr.message}`);

  await supabase.from("mentions").delete().eq("category", category.slug);
  await supabase.from("sources").delete().eq("category", category.slug);
  await supabase.from("sessions").delete().eq("category", category.slug);
  await supabase.from("entities").delete().eq("category", category.slug);

  if (entities.length > 0) {
    const { error } = await supabase.from("entities").insert(entities);
    if (error) throw new Error(`Failed to sync entities for ${category.slug}: ${error.message}`);
  }
  if (sessions.length > 0) {
    const { error } = await supabase.from("sessions").insert(sessions);
    if (error) throw new Error(`Failed to sync sessions for ${category.slug}: ${error.message}`);
  }
  if (mentions.length > 0) {
    const { error } = await supabase.from("mentions").insert(mentions);
    if (error) throw new Error(`Failed to sync mentions for ${category.slug}: ${error.message}`);
  }
  if (sources.length > 0) {
    const { error } = await supabase.from("sources").insert(sources);
    if (error) throw new Error(`Failed to sync sources for ${category.slug}: ${error.message}`);
  }
}

// ---------------------------------------------------------------------------
// Context Manager chat history
// ---------------------------------------------------------------------------

export async function createChatSession(category: string, title: string): Promise<string> {
  const { data, error } = await supabase
    .from("chat_sessions")
    .insert({ category, title })
    .select("id")
    .single();
  if (error || !data) throw new Error(`Failed to create chat session: ${error?.message}`);
  return data.id as string;
}

export async function touchChatSession(sessionId: string): Promise<void> {
  await supabase.from("chat_sessions").update({ updated_at: new Date().toISOString() }).eq("id", sessionId);
}

export async function appendChatMessage(
  sessionId: string,
  role: "user" | "assistant",
  content: string,
  sources?: unknown
): Promise<void> {
  const { error } = await supabase.from("chat_messages").insert({
    session_id: sessionId,
    role,
    content,
    sources_json: sources ? JSON.stringify(sources) : null,
  });
  if (error) throw new Error(`Failed to save chat message: ${error.message}`);
}

export async function listChatSessions(category: string, limit = 20) {
  const { data, error } = await supabase
    .from("chat_sessions")
    .select("id, title, created_at, updated_at")
    .eq("category", category)
    .order("updated_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`Failed to list chat sessions: ${error.message}`);
  return data ?? [];
}

export async function getChatMessages(sessionId: string) {
  const { data, error } = await supabase
    .from("chat_messages")
    .select("role, content, sources_json, created_at")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: true });
  if (error) throw new Error(`Failed to load chat messages: ${error.message}`);
  return (data ?? []).map((m) => ({
    role: m.role as "user" | "assistant",
    content: m.content as string,
    sources: m.sources_json ? JSON.parse(m.sources_json as string) : undefined,
  }));
}

/** All sources ever cited across a category's chat history, deduped by
 *  session_id, for the harness's "Documents" section (starts empty until
 *  a chat surfaces sources). */
export async function listChatSourcedSessions(category: string): Promise<{ session_id: string; agent: string }[]> {
  const sessions = await listChatSessions(category, 100);
  if (sessions.length === 0) return [];
  const { data, error } = await supabase
    .from("chat_messages")
    .select("sources_json")
    .in(
      "session_id",
      sessions.map((s) => s.id)
    )
    .eq("role", "assistant")
    .not("sources_json", "is", null);
  if (error) throw new Error(`Failed to load chat sources: ${error.message}`);

  const seen = new Map<string, { session_id: string; agent: string }>();
  for (const row of data ?? []) {
    try {
      const parsed = JSON.parse(row.sources_json as string) as { session_id: string; agent: string }[];
      for (const s of parsed) {
        if (!seen.has(s.session_id)) seen.set(s.session_id, s);
      }
    } catch {
      // skip malformed rows
    }
  }
  return Array.from(seen.values());
}

// ---------------------------------------------------------------------------
// Context Manager projects - user-created per-category projects
// ---------------------------------------------------------------------------

export async function createProject(category: string, name: string): Promise<{ id: string; name: string; created_at: string }> {
  const { data, error } = await supabase
    .from("projects")
    .insert({ category, name })
    .select("id, name, created_at")
    .single();
  if (error || !data) throw new Error(`Failed to create project: ${error?.message}`);
  return data;
}

export async function listProjects(category: string) {
  const { data, error } = await supabase
    .from("projects")
    .select("id, name, created_at")
    .eq("category", category)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`Failed to list projects: ${error.message}`);
  return data ?? [];
}

// ---------------------------------------------------------------------------
// Connect tools - real OAuth connections
// ---------------------------------------------------------------------------

export async function saveIntegration(
  category: string,
  provider: string,
  accessToken: string,
  refreshToken?: string,
  accountLabel?: string
): Promise<void> {
  const { error } = await supabase.from("integrations").upsert(
    {
      category,
      provider,
      access_token: accessToken,
      refresh_token: refreshToken ?? null,
      account_label: accountLabel ?? null,
      connected_at: new Date().toISOString(),
    },
    { onConflict: "category,provider" }
  );
  if (error) throw new Error(`Failed to save ${provider} connection: ${error.message}`);
}

export async function listConnectedProviders(category: string): Promise<Record<string, { account_label: string | null; connected_at: string }>> {
  const { data, error } = await supabase
    .from("integrations")
    .select("provider, account_label, connected_at")
    .eq("category", category);
  if (error) throw new Error(`Failed to list integrations: ${error.message}`);
  const out: Record<string, { account_label: string | null; connected_at: string }> = {};
  for (const row of data ?? []) {
    out[row.provider as string] = { account_label: row.account_label, connected_at: row.connected_at };
  }
  return out;
}

export async function deleteIntegration(category: string, provider: string): Promise<void> {
  const { error } = await supabase.from("integrations").delete().eq("category", category).eq("provider", provider);
  if (error) throw new Error(`Failed to disconnect ${provider}: ${error.message}`);
}
