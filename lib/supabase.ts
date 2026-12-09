// Supabase client for syncing metrics_cache to remote database
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getEnv } from "./env";
import { deriveFixId } from "./fixId";
import { classifyRetest } from "./retestResult";
import { checkRetest, startWarning } from "./retestSafeguards";
import { decryptSecret, encryptSecret, hashIssuedToken, isEncryptedSecret } from "./secretCrypto";
import { compareMeasurements, measureScope, pickMeasurementSessions, type CandidateSession, type RetestMeasurement, type SessionOutcome } from "./fixRetest";
import type { RunMetrics } from "./run-metrics";
import type { AccessRequestRow } from "./accessRequests";

// Lazily created on first use (not at module load) - on Cloudflare Workers,
// secrets/vars are only available once a request starts, not during
// cold-start module evaluation, so reading process.env at the top level
// here would throw "Missing SUPABASE_URL..." on every request.
let client: SupabaseClient | null = null;

function getClient(): SupabaseClient {
  if (client) return client;
  const supabaseUrl = getEnv("SUPABASE_URL");
  const supabaseServiceRoleKey = getEnv("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !supabaseServiceRoleKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment");
  }
  client = createClient(supabaseUrl, supabaseServiceRoleKey);
  return client;
}

export const supabase: SupabaseClient = new Proxy({} as SupabaseClient, {
  get(_target, prop, _receiver) {
    const real = getClient();
    const value = Reflect.get(real as object, prop);
    return typeof value === "function" ? value.bind(real) : value;
  },
});

/** Supabase/PostgREST caps a single request at ~1000 rows by default.
 *  Loops with .range() until a short page confirms everything's fetched -
 *  needed for any table read that isn't bounded to a handful of rows
 *  (mentions/sources especially, which can run into the thousands per
 *  category). */
export async function fetchAllRows<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const pageSize = 1000;
  let from = 0;
  const all: T[] = [];
  for (;;) {
    const { data, error } = await build(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    const rows = data ?? [];
    all.push(...rows);
    if (rows.length < pageSize) break;
    from += pageSize;
  }
  return all;
}

/** Ids per request in fetchAllRowsIn. Each id goes into the request URL,
 *  and a few hundred session ids pass the gateway's URL limit ("URI too long"). */
const IN_BATCH = 100;

/** fetchAllRows for an .in() filter over many ids: one request per batch of
 *  ids, rows concatenated in batch order. */
export async function fetchAllRowsIn<T>(
  ids: string[],
  build: (ids: string[], from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const all: T[] = [];
  for (let i = 0; i < ids.length; i += IN_BATCH) {
    const batch = ids.slice(i, i + IN_BATCH);
    all.push(...(await fetchAllRows<T>((from, to) => build(batch, from, to))));
  }
  return all;
}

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
  is_demo: boolean;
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
  run_id: string | null;
  repeat_index: number;
  config_hash: string | null;
  config_json: string | null;
  raw_json: string;
}
export interface SupabaseRunRow {
  run_id: string;
  category: string;
  started_at: string;
  finished_at: string | null;
  runner: string;
  git_sha: string | null;
  category_hash: string;
  config_hash: string;
  config_json: string;
  task_set: string | null;
  question_ids_json: string;
  control_set: string | null;
  control_question_ids_json: string;
  is_legacy: boolean;
  metrics_json: string | null;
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
export interface SupabaseVerticalRow {
  category: string;
  slug: string;
  name: string;
  audience: string | null;
  headline_question: string | null;
}
export interface SupabaseQuestionRow {
  id: string;
  category: string;
  vertical: string;
  intent: string | null;
  phrasing_a: string | null;
  phrasing_b: string | null;
  phrasing_c: string | null;
}
export interface SupabaseDomainTagRow {
  category: string;
  domain: string;
  tag: string;
  label: string | null;
  entity_id: string | null;
}
export interface SupabaseFixRow {
  category: string;
  /** Stable id (lib/fixId.ts). Omitted before the fix_id migration is applied. */
  fix_id?: string;
  rank: number;
  title: string;
  action: string;
  why: string | null;
  model_urls_json: string;
  uplift_estimate: string | null;
  surface_tag: string | null;
}

/** Loose URL match - strips protocol/www/trailing slash so
 *  "https://cloudinary.com/products/video" and "cloudinary.com/products/video/"
 *  are recognized as the same page. */
function normalizeUrl(url: string): string {
  return url.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");
}

/** For each fix, finds which sessions actually read one of its cited
 *  model_urls, and which buyer questions those sessions belong to - so a
 *  retest can target runner/run.ts's --questions flag at exactly this
 *  fix's sessions instead of the whole category. Computed at sync time
 *  (not stored by the hand-authored data/fixes/<slug>.json) since it's a
 *  join only possible once sources are loaded. */
function computeFixLinkage(
  fixes: SupabaseFixRow[],
  sources: SupabaseSourceRow[],
  sessions: SupabaseSessionRow[]
): Map<string, { sessionIds: string[]; questionIds: string[] }> {
  const questionBySession = new Map(sessions.map((s) => [s.session_id, s.question_id]));
  const sessionIdsByUrl = new Map<string, Set<string>>();
  for (const source of sources) {
    const key = normalizeUrl(source.url);
    if (!sessionIdsByUrl.has(key)) sessionIdsByUrl.set(key, new Set());
    sessionIdsByUrl.get(key)!.add(source.session_id);
  }

  const out = new Map<string, { sessionIds: string[]; questionIds: string[] }>();
  for (const fix of fixes) {
    let modelUrls: { url: string }[] = [];
    try {
      modelUrls = JSON.parse(fix.model_urls_json || "[]");
    } catch {
      modelUrls = [];
    }
    const sessionIds = new Set<string>();
    for (const { url } of modelUrls) {
      for (const sid of sessionIdsByUrl.get(normalizeUrl(url)) ?? []) sessionIds.add(sid);
    }
    const questionIds = new Set<string>();
    for (const sid of sessionIds) {
      const qid = questionBySession.get(sid);
      if (qid) questionIds.add(qid);
    }
    out.set(fix.title, { sessionIds: [...sessionIds], questionIds: [...questionIds] });
  }
  return out;
}

export async function syncCategoryDataToSupabase(data: {
  category: SupabaseCategoryRow;
  runs: SupabaseRunRow[];
  entities: SupabaseEntityRow[];
  sessions: SupabaseSessionRow[];
  mentions: SupabaseMentionRow[];
  sources: SupabaseSourceRow[];
  verticals: SupabaseVerticalRow[];
  questions: SupabaseQuestionRow[];
  domainTags: SupabaseDomainTagRow[];
  fixes: SupabaseFixRow[];
}): Promise<void> {
  const { category, runs, entities, sessions, mentions, sources, verticals, questions, domainTags, fixes } = data;

  let { error: catErr } = await supabase.from("categories").upsert(category, { onConflict: "slug" });
  if (catErr && /is_demo/.test(catErr.message)) {
    // The is_demo migration hasn't been run against this Supabase project
    // yet - fall back to syncing without it rather than failing the whole
    // ingest for every category until someone remembers to run it.
    const { is_demo: _unused, ...withoutIsDemo } = category;
    ({ error: catErr } = await supabase.from("categories").upsert(withoutIsDemo, { onConflict: "slug" }));
  }
  if (catErr) throw new Error(`Failed to sync category ${category.slug}: ${catErr.message}`);

  if (runs.length > 0) {
    const { error } = await supabase.from("runs").upsert(runs, { onConflict: "run_id" });
    if (error) throw new Error(`Failed to sync runs for ${category.slug}: ${error.message}`);
  }

  // A fix keeps its id when its title is edited. Dependent rows (status,
  // history, drafts, retests, revisions, activation tickets) are keyed by
  // title, so move them to the new title before the old rows disappear.
  try {
    const { data: previous } = await supabase.from("fixes").select("title, fix_id").eq("category", category.slug);
    const oldTitleById = new Map((previous ?? []).filter((r) => r.fix_id).map((r) => [r.fix_id as string, r.title as string]));
    for (const fix of fixes) {
      const oldTitle = fix.fix_id ? oldTitleById.get(fix.fix_id) : undefined;
      if (oldTitle && oldTitle !== fix.title) {
        const moved = await renameFixTitle(category.slug, oldTitle, fix.title);
        console.log(`  fix ${fix.fix_id} retitled; moved ${moved} dependent record(s)`);
      }
    }
  } catch {
    // fixes.fix_id isn't migrated yet - nothing to carry over.
  }

  // Preserve the original baseline before this sync overwrites it: every
  // ingest deletes and reinserts all of `fixes`, so without snapshotting
  // the outgoing content first, an edited or retired fix's prior
  // action/why/sources would simply vanish with no trace.
  try {
    const { data: existingFixes } = await supabase
      .from("fixes")
      .select("title, action, why, model_urls_json, uplift_estimate, surface_tag")
      .eq("category", category.slug);
    const incomingByTitle = new Map(fixes.map((f) => [f.title, f]));
    const revisions = (existingFixes ?? [])
      .filter((old) => {
        const next = incomingByTitle.get(old.title as string);
        return !next || next.action !== old.action || next.why !== old.why || next.model_urls_json !== old.model_urls_json;
      })
      .map(({ title, ...rest }) => ({ category: category.slug, fix_title: title as string, ...rest }));
    if (revisions.length > 0) {
      const { error: revErr } = await supabase.from("fix_revisions").insert(revisions);
      if (revErr) console.warn(`  could not preserve ${revisions.length} prior fix version(s): ${revErr.message}`);
    }
  } catch {
    // fix_revisions table may not be migrated yet - don't block the sync
    // over a history feature that hasn't been provisioned.
  }

  await supabase.from("mentions").delete().eq("category", category.slug);
  await supabase.from("sources").delete().eq("category", category.slug);
  await supabase.from("sessions").delete().eq("category", category.slug);
  await supabase.from("entities").delete().eq("category", category.slug);
  await supabase.from("verticals").delete().eq("category", category.slug);
  await supabase.from("questions").delete().eq("category", category.slug);
  await supabase.from("domain_tags").delete().eq("category", category.slug);
  await supabase.from("fixes").delete().eq("category", category.slug);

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
  if (verticals.length > 0) {
    const { error } = await supabase.from("verticals").insert(verticals);
    if (error) throw new Error(`Failed to sync verticals for ${category.slug}: ${error.message}`);
  }
  if (questions.length > 0) {
    const { error } = await supabase.from("questions").insert(questions);
    if (error) throw new Error(`Failed to sync questions for ${category.slug}: ${error.message}`);
  }
  if (domainTags.length > 0) {
    const { error } = await supabase.from("domain_tags").insert(domainTags);
    if (error) throw new Error(`Failed to sync domain tags for ${category.slug}: ${error.message}`);
  }
  if (fixes.length > 0) {
    const linkage = computeFixLinkage(fixes, sources, sessions);
    const fixesWithLinkage = fixes.map((f) => {
      const link = linkage.get(f.title);
      return {
        ...f,
        linked_session_ids_json: JSON.stringify(link?.sessionIds ?? []),
        linked_question_ids_json: JSON.stringify(link?.questionIds ?? []),
      };
    });
    let rows = fixesWithLinkage as unknown as Record<string, unknown>[];
    let { error } = await supabase.from("fixes").insert(rows);
    // Columns added by later migrations: drop whichever one this database
    // doesn't have yet and retry, so an ingest never fails on a missing column.
    for (let attempt = 0; attempt < 2 && error; attempt++) {
      if (/fix_id/.test(error.message)) rows = rows.map(({ fix_id: _id, ...rest }) => rest);
      else if (/linked_(session|question)_ids_json/.test(error.message)) {
        rows = rows.map(({ linked_session_ids_json: _s, linked_question_ids_json: _q, ...rest }) => rest);
      } else break;
      ({ error } = await supabase.from("fixes").insert(rows));
    }
    if (error) throw new Error(`Failed to sync fixes for ${category.slug}: ${error.message}`);
  }
}

// ---------------------------------------------------------------------------
// Context Manager chat history
// ---------------------------------------------------------------------------

export async function createChatSession(
  category: string,
  title: string,
  opts?: { agentId?: string; projectId?: string }
): Promise<string> {
  const { data, error } = await supabase
    .from("chat_sessions")
    .insert({ category, title, agent_id: opts?.agentId ?? null, project_id: opts?.projectId ?? null })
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

export async function listChatSessions(
  category: string,
  limit = 20,
  filter?: { agentId?: string; projectId?: string }
) {
  let query = supabase
    .from("chat_sessions")
    .select("id, title, created_at, updated_at, agent_id, project_id")
    .eq("category", category);
  if (filter?.agentId) query = query.eq("agent_id", filter.agentId);
  if (filter?.projectId) query = query.eq("project_id", filter.projectId);
  const { data, error } = await query.order("updated_at", { ascending: false }).limit(limit);
  if (error) throw new Error(`Failed to list chat sessions: ${error.message}`);
  const sessions = data ?? [];
  if (sessions.length === 0) return [];

  // One extra query (not N+1) to pull each thread's latest assistant reply
  // as a free "what was this about" preview - no LLM call needed since the
  // answer is already persisted.
  const { data: lastMessages } = await supabase
    .from("chat_messages")
    .select("session_id, content, created_at")
    .in(
      "session_id",
      sessions.map((s) => s.id)
    )
    .eq("role", "assistant")
    .order("created_at", { ascending: false });

  const previewBySession = new Map<string, string>();
  for (const row of lastMessages ?? []) {
    const sid = row.session_id as string;
    if (!previewBySession.has(sid)) {
      previewBySession.set(sid, (row.content as string).slice(0, 110));
    }
  }

  return sessions.map((s) => ({ ...s, preview: previewBySession.get(s.id as string) ?? null }));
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

/** Which category a chat session belongs to - used to make sure a client
 *  can't read another brand's chat transcript by guessing/reusing a
 *  session id that isn't theirs. */
export async function getChatSessionCategory(sessionId: string): Promise<string | null> {
  const { data, error } = await supabase.from("chat_sessions").select("category").eq("id", sessionId).maybeSingle();
  if (error) throw new Error(`Failed to look up chat session: ${error.message}`);
  return (data?.category as string | undefined) ?? null;
}

/** Category + agent/project scope for a session - lets the UI re-activate
 *  the right "chatting as" pill when a past conversation is resumed (see
 *  ContextManagerHarness's handleOpenSession), instead of silently losing
 *  the active agent persona on resume. */
export async function getChatSessionMeta(sessionId: string): Promise<{ category: string; agent_id: string | null; project_id: string | null } | null> {
  const { data, error } = await supabase
    .from("chat_sessions")
    .select("category, agent_id, project_id")
    .eq("id", sessionId)
    .maybeSingle();
  if (error || !data) return null;
  return {
    category: data.category as string,
    agent_id: (data.agent_id as string | null) ?? null,
    project_id: (data.project_id as string | null) ?? null,
  };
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

export async function getProject(id: string): Promise<{ id: string; category: string; name: string; created_at: string } | null> {
  const { data, error } = await supabase.from("projects").select("id, category, name, created_at").eq("id", id).maybeSingle();
  if (error || !data) return null;
  return data;
}

export async function renameProject(id: string, name: string): Promise<void> {
  const { error } = await supabase.from("projects").update({ name }).eq("id", id);
  if (error) throw new Error(`Failed to rename project: ${error.message}`);
}

export async function deleteProject(id: string): Promise<void> {
  const { error } = await supabase.from("projects").delete().eq("id", id);
  if (error) throw new Error(`Failed to delete project: ${error.message}`);
}

// ---------------------------------------------------------------------------
// Connect tools - real OAuth connections
// ---------------------------------------------------------------------------

let warnedUnencrypted = false;
/** Staged rollout: without INTEGRATION_ENCRYPTION_KEY new integration
 *  secrets are stored as plaintext. Warn once per process; never log values. */
function warnIfIntegrationSecretsUnencrypted(key: string | undefined): void {
  if (key || warnedUnencrypted) return;
  warnedUnencrypted = true;
  console.warn("[integrations] INTEGRATION_ENCRYPTION_KEY is not set; integration secrets are being stored unencrypted. Set it to enable encryption at rest.");
}

export async function saveIntegration(
  category: string,
  provider: string,
  accessToken: string,
  refreshToken?: string,
  accountLabel?: string,
  configJson?: Record<string, unknown> | null
): Promise<void> {
  const encryptionKey = getEnv("INTEGRATION_ENCRYPTION_KEY");
  warnIfIntegrationSecretsUnencrypted(encryptionKey);
  const { error } = await supabase.from("integrations").upsert(
    {
      category,
      provider,
      access_token: await encryptSecret(accessToken, encryptionKey),
      refresh_token: refreshToken ? await encryptSecret(refreshToken, encryptionKey) : null,
      account_label: accountLabel ?? null,
      ...(configJson ? { config_json: JSON.stringify(configJson) } : {}),
      connected_at: new Date().toISOString(),
    },
    { onConflict: "category,provider" }
  );
  if (error) throw new Error(`Failed to save ${provider} connection: ${error.message}`);
}

/** All categories that have connected their own LLM key, for the admin
 *  clients table's adoption indicator - one query instead of one per row. */
export async function listOwnLlmConnectedCategories(): Promise<Set<string>> {
  const { data, error } = await supabase.from("integrations").select("category").eq("provider", "own_llm");
  if (error) throw new Error(`Failed to list own_llm connections: ${error.message}`);
  return new Set((data ?? []).map((r) => r.category as string));
}

export async function listConnectedProviders(
  category: string
): Promise<Record<string, { account_label: string | null; connected_at: string; last_used_at: string | null; config: Record<string, unknown> }>> {
  const { data, error } = await supabase
    .from("integrations")
    .select("provider, account_label, connected_at, last_used_at, config_json")
    .eq("category", category);
  if (error) throw new Error(`Failed to list integrations: ${error.message}`);
  const out: Record<string, { account_label: string | null; connected_at: string; last_used_at: string | null; config: Record<string, unknown> }> = {};
  for (const row of data ?? []) {
    out[row.provider as string] = {
      account_label: row.account_label,
      connected_at: row.connected_at,
      last_used_at: (row.last_used_at as string) ?? null,
      config: (() => {
        try { return JSON.parse((row.config_json as string) || "{}"); } catch { return {}; }
      })(),
    };
  }
  return out;
}

/** Bumped on every real MCP tools/call (not just when a token is
 *  generated) so the AgentSq Plugin page can show an honest "waiting for
 *  first connection" vs "connected, last used X ago". Best-effort - a
 *  failure here shouldn't break the actual tool call. */
export async function touchIntegrationUsage(category: string, provider: string): Promise<void> {
  await supabase.from("integrations").update({ last_used_at: new Date().toISOString() }).eq("category", category).eq("provider", provider);
}

export async function deleteIntegration(category: string, provider: string): Promise<void> {
  const { error } = await supabase.from("integrations").delete().eq("category", category).eq("provider", provider);
  if (error) throw new Error(`Failed to disconnect ${provider}: ${error.message}`);
}

// ---------------------------------------------------------------------------
// MCP rate limiting - fixed-window counters stored directly on the "mcp"
// integrations row (no extra table/Redis/KV needed at this call volume).
// Two tiers: a loose per-minute cap across all tools (app/api/mcp/route.ts
// calls this on every tools/call), and a tighter per-hour cap applied only
// to tools that cost real OpenRouter $ per call.
// ---------------------------------------------------------------------------

const MCP_PER_MINUTE_LIMIT = 30;
const MCP_PER_HOUR_LIMIT = 20;

export interface McpRateLimitResult {
  allowed: boolean;
  retryAfterSeconds?: number;
}

async function checkMcpFixedWindow(
  category: string,
  windowStartCol: "rl_minute_window_start" | "rl_hour_window_start",
  countCol: "rl_minute_count" | "rl_hour_count",
  windowSeconds: number,
  limit: number
): Promise<McpRateLimitResult> {
  const { data, error } = await supabase
    .from("integrations")
    .select(`${windowStartCol}, ${countCol}`)
    .eq("category", category)
    .eq("provider", "mcp")
    .maybeSingle();
  // No row means the token lookup already failed upstream (shouldn't reach
  // here) - fail open rather than blocking on a missing row.
  if (error || !data) return { allowed: true };

  const row = data as unknown as Record<string, unknown>;
  const now = Date.now();
  const windowStart = row[windowStartCol] ? new Date(row[windowStartCol] as string).getTime() : 0;
  const count = (row[countCol] as number) ?? 0;
  const withinWindow = now - windowStart < windowSeconds * 1000;

  if (!withinWindow) {
    await supabase
      .from("integrations")
      .update({ [windowStartCol]: new Date(now).toISOString(), [countCol]: 1 })
      .eq("category", category)
      .eq("provider", "mcp");
    return { allowed: true };
  }

  if (count >= limit) {
    return { allowed: false, retryAfterSeconds: Math.ceil((windowSeconds * 1000 - (now - windowStart)) / 1000) };
  }

  await supabase
    .from("integrations")
    .update({ [countCol]: count + 1 })
    .eq("category", category)
    .eq("provider", "mcp");
  return { allowed: true };
}

/** Every MCP tool call is checked against this - 30/minute per category. */
export async function checkMcpMinuteRateLimit(category: string): Promise<McpRateLimitResult> {
  return checkMcpFixedWindow(category, "rl_minute_window_start", "rl_minute_count", 60, MCP_PER_MINUTE_LIMIT);
}

/** Only the OpenRouter-calling tools (ask_agent_squared, draft_fix_content)
 *  are also checked against this tighter 20/hour cap. */
export async function checkMcpHourlyRateLimit(category: string): Promise<McpRateLimitResult> {
  return checkMcpFixedWindow(category, "rl_hour_window_start", "rl_hour_count", 3600, MCP_PER_HOUR_LIMIT);
}

// ---------------------------------------------------------------------------
// MCP usage log - a privacy-respecting middle ground between no visibility
// and a full transcript (see db/supabase-migration.sql's comment on
// mcp_usage_log for the reasoning). Shown on both the admin Monitoring page
// and the client's own AgentSq Plugin page.
// ---------------------------------------------------------------------------

const MCP_USAGE_PREVIEW_MAX_LENGTH = 120;
const MCP_USAGE_RETENTION_DAYS = 30;

export function truncateMcpPreview(text: string): string {
  const trimmed = text.trim();
  return trimmed.length > MCP_USAGE_PREVIEW_MAX_LENGTH ? `${trimmed.slice(0, MCP_USAGE_PREVIEW_MAX_LENGTH)}…` : trimmed;
}

/** Logs a tool call's name + a truncated preview (never the full LLM
 *  answer), then best-effort prunes anything older than the retention
 *  window for this category - keeps the table small without needing a
 *  separate cron job. */
export async function logMcpUsage(category: string, tool: string, preview: string | null): Promise<void> {
  await supabase.from("mcp_usage_log").insert({ category, tool, preview });
  const cutoff = new Date(Date.now() - MCP_USAGE_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await supabase.from("mcp_usage_log").delete().eq("category", category).lt("created_at", cutoff);
}

export interface McpUsageEntry {
  tool: string;
  preview: string | null;
  created_at: string;
}

export async function getRecentMcpUsage(category: string, limit = 10): Promise<McpUsageEntry[]> {
  const { data, error } = await supabase
    .from("mcp_usage_log")
    .select("tool, preview, created_at")
    .eq("category", category)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) return [];
  return (data ?? []) as McpUsageEntry[];
}

export interface McpIntegrationOverview {
  category: string;
  connectedAt: string;
  lastUsedAt: string | null;
  callsToday: number;
}

/** Cross-category view for the admin Monitoring page's Integrations tab -
 *  every category that has ever generated an MCP token, how recently their
 *  LLM last called in, and how many calls today. */
export async function listMcpIntegrationsOverview(): Promise<McpIntegrationOverview[]> {
  const { data, error } = await supabase.from("integrations").select("category, connected_at, last_used_at").eq("provider", "mcp");
  if (error) throw new Error(`Failed to list MCP integrations: ${error.message}`);
  const rows = data ?? [];
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const counts = await Promise.all(
    rows.map((r) =>
      supabase
        .from("mcp_usage_log")
        .select("id", { count: "exact", head: true })
        .eq("category", r.category as string)
        .gte("created_at", since)
    )
  );
  return rows
    .map((r, i) => ({
      category: r.category as string,
      connectedAt: r.connected_at as string,
      lastUsedAt: (r.last_used_at as string) ?? null,
      callsToday: counts[i].count ?? 0,
    }))
    .sort((a, b) => (b.lastUsedAt ?? "").localeCompare(a.lastUsedAt ?? ""));
}

// ---------------------------------------------------------------------------
// Job runs - append-only log of scheduled/background job executions (the
// daily visibility-alerts cron, run manually or via GitHub Actions), so the
// admin Monitoring page's Jobs tab shows real pass/fail history instead of
// admins having to guess whether the cron actually fired.
// ---------------------------------------------------------------------------

export async function logJobRun(jobName: string, trigger: "manual" | "cron", status: "success" | "error", detail?: string): Promise<void> {
  await supabase.from("job_runs").insert({ job_name: jobName, trigger, status, detail: detail ?? null });
}

export interface JobRunEntry {
  trigger: string;
  status: string;
  detail: string | null;
  ran_at: string;
}

export async function getRecentJobRuns(jobName: string, limit = 10): Promise<JobRunEntry[]> {
  const { data, error } = await supabase
    .from("job_runs")
    .select("trigger, status, detail, ran_at")
    .eq("job_name", jobName)
    .order("ran_at", { ascending: false })
    .limit(limit);
  if (error) return [];
  return (data ?? []) as JobRunEntry[];
}

// ---------------------------------------------------------------------------
// Sheet exports - append-only log of "Export to Google Sheets" clicks, shown
// as clickable entries in the Context Manager workspace's Sheets section.
// ---------------------------------------------------------------------------

export async function recordSheetExport(category: string, title: string, url: string): Promise<void> {
  const { error } = await supabase.from("sheet_exports").insert({ category, title, url });
  if (error) throw new Error(`Failed to record sheet export: ${error.message}`);
}

export async function listSheetExports(category: string, limit = 20): Promise<{ id: number; title: string; url: string; created_at: string }[]> {
  const { data, error } = await supabase
    .from("sheet_exports")
    .select("id, title, url, created_at")
    .eq("category", category)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) return [];
  return data ?? [];
}

/** Resolves which category a "vscode" personal access token belongs to -
 *  lets /api/context-manager authenticate external callers (VS Code, curl)
 *  via `Authorization: Bearer <token>` instead of a browser session cookie.
 *  Null if the token is unknown/revoked. */
export async function getCategoryByVscodeToken(token: string): Promise<string | null> {
  return (await getIssuedToken("vscode", token))?.category ?? null;
}

/** Same lookup as getCategoryByVscodeToken, generalized to any token-based
 *  provider (currently just "mcp") so new ones don't need their own
 *  near-duplicate function. */
export async function getCategoryByIntegrationToken(provider: string, token: string): Promise<string | null> {
  return (await getIssuedToken(provider, token))?.category ?? null;
}

export interface IssuedTokenSummary {
  id: string;
  provider: string;
  created_at: string;
  expires_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  /** User who generated it; null for tokens moved over from before this was recorded. */
  created_by: string | null;
}

export async function createIssuedToken(
  category: string,
  provider: "mcp" | "vscode",
  token: string,
  createdBy: string | null,
  expiresInDays = 365
): Promise<{ id: string; expires_at: string }> {
  const expiresAt = new Date(Date.now() + expiresInDays * 86400_000).toISOString();
  const { data: existingIntegration } = await supabase.from("integrations").select("category")
    .eq("category", category).eq("provider", provider).maybeSingle();
  if (!existingIntegration) {
    const { error: metadataError } = await supabase.from("integrations").insert({
      category,
      provider,
      access_token: "",
      refresh_token: null,
      connected_at: new Date().toISOString(),
    });
    if (metadataError) throw new Error(`Failed to save ${provider} connection metadata: ${metadataError.message}`);
  }
  const { data, error } = await supabase.from("issued_tokens")
    .insert({ category, provider, token_hash: await hashIssuedToken(token), created_by: createdBy, expires_at: expiresAt })
    .select("id, expires_at")
    .single();
  if (error || !data) throw new Error(`Failed to issue ${provider} token: ${error?.message ?? "unknown error"}`);
  return { id: data.id as string, expires_at: data.expires_at as string };
}

export async function listIssuedTokens(category: string): Promise<IssuedTokenSummary[]> {
  const { data, error } = await supabase.from("issued_tokens")
    .select("id, provider, created_at, expires_at, last_used_at, revoked_at, created_by")
    .eq("category", category)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`Failed to list issued tokens: ${error.message}`);
  return (data ?? []) as IssuedTokenSummary[];
}

export async function revokeIssuedToken(category: string, tokenId: string): Promise<void> {
  const { error } = await supabase.from("issued_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .eq("category", category)
    .eq("id", tokenId)
    .is("revoked_at", null);
  if (error) throw new Error(`Failed to revoke issued token: ${error.message}`);
}

export async function revokeIssuedTokensForProvider(category: string, provider: "mcp" | "vscode"): Promise<void> {
  const { error } = await supabase.from("issued_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .eq("category", category)
    .eq("provider", provider)
    .is("revoked_at", null);
  if (error) throw new Error(`Failed to revoke ${provider} tokens: ${error.message}`);
}

export async function getIssuedToken(provider: string, token: string): Promise<{ category: string; tokenId: string } | null> {
  const tokenHash = await hashIssuedToken(token);
  const { data, error } = await supabase.from("issued_tokens")
    .select("id, category")
    .eq("provider", provider)
    .eq("token_hash", tokenHash)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .limit(1)
    .maybeSingle();
  if (!error && data) {
    await supabase.from("issued_tokens").update({ last_used_at: new Date().toISOString() }).eq("id", data.id);
    return { category: data.category as string, tokenId: data.id as string };
  }

  // Compatibility window for tokens issued before the migration is applied.
  const { data: legacy } = await supabase.from("integrations")
    .select("category, access_token")
    .eq("provider", provider)
    .eq("access_token", token)
    .limit(1)
    .maybeSingle();
  if (legacy) return { category: legacy.category as string, tokenId: "legacy" };
  return null;
}

/** Reads a single provider's raw token for server-side use only (e.g. the
 *  "own_llm" OpenRouter key for "Put an agent on it" -> "Connect your own
 *  LLM") - null if never connected. Never exposed back to the browser. */
export async function getIntegrationAccessToken(category: string, provider: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("integrations")
    .select("access_token")
    .eq("category", category)
    .eq("provider", provider)
    .limit(1);
  if (error) throw new Error(`Failed to read ${provider} connection: ${error.message}`);
  const raw = (data?.[0]?.access_token as string | undefined) ?? null;
  const key = getEnv("INTEGRATION_ENCRYPTION_KEY");
  if (raw && key && !isEncryptedSecret(raw)) {
    const encrypted = await encryptSecret(raw, key);
    await supabase.from("integrations").update({ access_token: encrypted }).eq("category", category).eq("provider", provider);
  }
  return decryptSecret(raw, key);
}

/** Same as getIntegrationAccessToken but also returns the refresh token -
 *  needed by OAuth providers (e.g. "google_sheets") whose access token
 *  expires and must be refreshed server-side before each use. */
export async function getIntegrationTokens(
  category: string,
  provider: string
): Promise<{ access_token: string; refresh_token: string | null } | null> {
  const { data, error } = await supabase
    .from("integrations")
    .select("access_token, refresh_token")
    .eq("category", category)
    .eq("provider", provider)
    .limit(1);
  if (error) throw new Error(`Failed to read ${provider} connection: ${error.message}`);
  const row = data?.[0];
  if (!row) return null;
  const key = getEnv("INTEGRATION_ENCRYPTION_KEY");
  const rawAccess = row.access_token as string;
  const rawRefresh = (row.refresh_token as string | null) ?? null;
  const update: Record<string, string> = {};
  if (key && !isEncryptedSecret(rawAccess)) update.access_token = await encryptSecret(rawAccess, key);
  if (key && rawRefresh && !isEncryptedSecret(rawRefresh)) update.refresh_token = await encryptSecret(rawRefresh, key);
  if (Object.keys(update).length > 0) {
    await supabase.from("integrations").update(update).eq("category", category).eq("provider", provider);
  }
  return {
    access_token: (await decryptSecret(rawAccess, key)) ?? "",
    refresh_token: await decryptSecret(rawRefresh, key),
  };
}

export async function getIntegrationConfig(category: string, provider: string): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.from("integrations").select("config_json")
    .eq("category", category).eq("provider", provider).maybeSingle();
  if (error || !data?.config_json) return {};
  try { return JSON.parse(data.config_json as string) as Record<string, unknown>; } catch { return {}; }
}

export async function saveIntegrationConfig(category: string, provider: string, config: Record<string, unknown>): Promise<void> {
  const { error } = await supabase.from("integrations").update({ config_json: JSON.stringify(config) })
    .eq("category", category).eq("provider", provider);
  if (error) throw new Error(`Failed to update ${provider} settings: ${error.message}`);
}

// ---------------------------------------------------------------------------
// Client agents - "Build Agent" in Context Manager: multiple named, custom
// chat personas (system prompt addition + optional model override) per
// category, each with its own resumable chat history (chat_sessions.agent_id).
// ---------------------------------------------------------------------------

export interface ClientAgentConfig {
  id: string;
  name: string;
  persona: string;
  model: string | null;
  created_at: string;
  updated_at: string;
}

/** Empty array (never throws) if the client_agents table doesn't exist yet,
 *  so this stays a no-op until the migration is run. */
export async function listClientAgents(category: string): Promise<ClientAgentConfig[]> {
  const { data, error } = await supabase
    .from("client_agents")
    .select("id, name, persona, model, created_at, updated_at")
    .eq("category", category)
    .order("created_at", { ascending: false });
  if (error) return [];
  return (data ?? []) as ClientAgentConfig[];
}

export async function getClientAgentById(id: string): Promise<ClientAgentConfig | null> {
  const { data, error } = await supabase
    .from("client_agents")
    .select("id, name, persona, model, created_at, updated_at")
    .eq("id", id)
    .maybeSingle();
  if (error || !data) return null;
  return data as ClientAgentConfig;
}

export async function createClientAgent(category: string, name: string, persona: string, model: string | null): Promise<ClientAgentConfig> {
  const { data, error } = await supabase
    .from("client_agents")
    .insert({ category, name, persona, model })
    .select("id, name, persona, model, created_at, updated_at")
    .single();
  if (error || !data) throw new Error(`Failed to create agent: ${error?.message}`);
  return data as ClientAgentConfig;
}

export async function updateClientAgent(id: string, name: string, persona: string, model: string | null): Promise<void> {
  const { error } = await supabase
    .from("client_agents")
    .update({ name, persona, model, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error(`Failed to update agent: ${error.message}`);
}

export async function deleteClientAgent(id: string): Promise<void> {
  const { error } = await supabase.from("client_agents").delete().eq("id", id);
  if (error) throw new Error(`Failed to delete agent: ${error.message}`);
}

// ---------------------------------------------------------------------------
// Metrics snapshots - append-only history for trend charts
// ---------------------------------------------------------------------------

export interface MetricsSnapshot {
  computed_at: string;
  n_sessions: number;
  brand_first_pct: number;
  brand_seen_pct: number;
  n_sites_read: number;
}

/** Appends one row - never upserts - so every aggregate run grows the
 *  history instead of overwriting the previous point. */
export async function insertMetricsSnapshot(category: string, snapshot: MetricsSnapshot): Promise<void> {
  const { error } = await supabase.from("metrics_snapshots").insert({ category, ...snapshot });
  if (error) throw new Error(`Failed to insert metrics snapshot for ${category}: ${error.message}`);
}

export async function getMetricsSnapshots(category: string, limit = 90): Promise<MetricsSnapshot[]> {
  const { data, error } = await supabase
    .from("metrics_snapshots")
    .select("computed_at, n_sessions, brand_first_pct, brand_seen_pct, n_sites_read")
    .eq("category", category)
    .order("computed_at", { ascending: true })
    .limit(limit);
  if (error) throw new Error(`Failed to load metrics snapshots for ${category}: ${error.message}`);
  return data ?? [];
}

// ---------------------------------------------------------------------------
// Fix status - tracked separately from `fixes` (see db/supabase-migration.sql
// for why), keyed by (category, fix_title).
// ---------------------------------------------------------------------------

export type FixStatus = "open" | "in_progress" | "done" | "ignored";

export type ExecutionRoute = "agent" | "own_llm" | "activation";
export type ChangeState = "none" | "handoff_sent" | "draft_returned" | "implemented";

const CHANGE_STATE_ORDER: Record<ChangeState, number> = { none: 0, handoff_sent: 1, draft_returned: 2, implemented: 3 };

export interface FixStatusRow {
  status: FixStatus;
  status_changed_at: string;
  issue_url: string | null;
  in_progress_note: string | null;
  done_note: string | null;
  execution_route: ExecutionRoute | null;
  change_state: ChangeState;
  draft_returned_at: string | null;
  implemented_at: string | null;
  owner_id: string | null;
}

export async function getFixStatuses(category: string): Promise<Record<string, FixStatusRow>> {
  const { data, error } = await supabase
    .from("fix_status")
    .select(
      "fix_title, status, status_changed_at, issue_url, in_progress_note, done_note, execution_route, change_state, draft_returned_at, implemented_at, owner_id"
    )
    .eq("category", category);
  if (error) throw new Error(`Failed to load fix statuses for ${category}: ${error.message}`);
  const out: Record<string, FixStatusRow> = {};
  for (const row of data ?? []) {
    out[row.fix_title as string] = {
      status: row.status as FixStatus,
      status_changed_at: row.status_changed_at as string,
      issue_url: (row.issue_url as string) ?? null,
      in_progress_note: (row.in_progress_note as string) ?? null,
      done_note: (row.done_note as string) ?? null,
      execution_route: (row.execution_route as ExecutionRoute) ?? null,
      change_state: (row.change_state as ChangeState) ?? "none",
      draft_returned_at: (row.draft_returned_at as string) ?? null,
      implemented_at: (row.implemented_at as string) ?? null,
      owner_id: (row.owner_id as string) ?? null,
    };
  }
  return out;
}

export type FixStatusChangedBy = { type: "user" | "assistant" | "system"; label: string | null };

export async function setFixStatus(category: string, fixTitle: string, status: FixStatus, note?: string, changedBy?: FixStatusChangedBy): Promise<void> {
  const update: Record<string, unknown> = { category, fix_title: fixTitle, status, status_changed_at: new Date().toISOString() };
  if (note && status === "in_progress") update.in_progress_note = note;
  if (note && status === "done") update.done_note = note;
  const { error } = await supabase.from("fix_status").upsert(update, { onConflict: "category,fix_title" });
  if (error) throw new Error(`Failed to set fix status: ${error.message}`);
  // Append-only audit trail - every transition, not just the latest note,
  // so "Done" or "In progress" always has a permanent paper trail.
  await supabase.from("fix_status_history").insert({
    category, fix_title: fixTitle, status, note: note || null,
    changed_by_type: changedBy?.type ?? null, changed_by_label: changedBy?.label ?? null,
  });
}

export type FixStatusHistoryEntry = {
  status: FixStatus;
  note: string | null;
  created_at: string;
  changed_by_type: FixStatusChangedBy["type"] | null;
  changed_by_label: string | null;
};

export async function getFixStatusHistory(category: string, fixTitle: string, limit = 20): Promise<FixStatusHistoryEntry[]> {
  const { data, error } = await supabase
    .from("fix_status_history")
    .select("status, note, created_at, changed_by_type, changed_by_label")
    .eq("category", category)
    .eq("fix_title", fixTitle)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`Failed to load fix status history: ${error.message}`);
  return (data ?? []) as FixStatusHistoryEntry[];
}

export async function setFixIssueUrl(category: string, fixTitle: string, issueUrl: string): Promise<void> {
  const { error } = await supabase.from("fix_status").upsert(
    { category, fix_title: fixTitle, issue_url: issueUrl },
    { onConflict: "category,fix_title", ignoreDuplicates: false }
  );
  if (error) throw new Error(`Failed to save issue link: ${error.message}`);
}

/** Tables keyed by (category, fix_title) that must follow a fix when its title
 *  is edited. action_requests / action_audit_events are deliberately not here:
 *  they are an audit trail and keep the title as it was at the time. */
const TITLE_KEYED_TABLES = [
  "fix_status",
  "fix_status_history",
  "fix_drafts",
  "fix_retests",
  "fix_revisions",
  "activation_requests",
  "fix_route_attempts",
  "fix_notifications",
];

/** Moves everything recorded against a fix's old title - including its status
 *  and GitHub issue link - to the new title, so editing a title never orphans
 *  the fix's work. Tables not yet migrated are skipped. Returns rows moved. */
export async function renameFixTitle(category: string, oldTitle: string, newTitle: string): Promise<number> {
  let moved = 0;
  for (const table of TITLE_KEYED_TABLES) {
    const { data, error } = await supabase
      .from(table)
      .update({ fix_title: newTitle })
      .eq("category", category)
      .eq("fix_title", oldTitle)
      .select("fix_title");
    if (!error) moved += data?.length ?? 0;
  }
  return moved;
}

/** Who on the team is accountable for this fix - independent of execution
 *  route, since an agent-draft or own-LLM fix still needs a human owner,
 *  not just activation-team tickets (which have their own owner_id). */
export async function setFixOwner(category: string, fixTitle: string, ownerId: string | null): Promise<void> {
  const { error } = await supabase
    .from("fix_status")
    .upsert({ category, fix_title: fixTitle, owner_id: ownerId }, { onConflict: "category,fix_title" });
  if (error) throw new Error(`Failed to set fix owner: ${error.message}`);
}

/** A person's override of the calculated confidence score (lib/fixEvidence.ts);
 *  score null clears it. Needs the confidence_override migration. */
export async function setFixConfidenceOverride(
  category: string,
  fixTitle: string,
  score: number | null,
  note: string | null
): Promise<void> {
  const { error } = await supabase
    .from("fix_status")
    .upsert(
      { category, fix_title: fixTitle, confidence_override: score, confidence_override_note: score === null ? null : note },
      { onConflict: "category,fix_title" }
    );
  if (error) {
    throw new Error(
      /confidence_override/.test(error.message)
        ? "Confidence overrides need the latest database migration to be applied."
        : `Failed to set confidence override: ${error.message}`
    );
  }
}

/** Records which of the three execution routes a fix is being worked
 *  through - distinct from `status` so analytics can answer "how many
 *  fixes chose each route" without that choice being implicit. */
export async function setFixExecutionRoute(category: string, fixTitle: string, route: ExecutionRoute): Promise<void> {
  const { error } = await supabase
    .from("fix_status")
    .upsert({ category, fix_title: fixTitle, execution_route: route }, { onConflict: "category,fix_title" });
  if (error) throw new Error(`Failed to set execution route: ${error.message}`);
  await recordRouteAttempt(category, fixTitle, route);
}

/** Sets the workflow stage of a fix, independent of the open/in_progress/done
 *  status: handoff_sent -> draft_returned -> implemented. "Done" alone can't
 *  tell a returned draft from a shipped change, and neither says whether
 *  visibility improved - that is the measured outcome of a retest. Also
 *  stamps the stage on the current route attempt, with any output reference. */
export async function setFixChangeState(
  category: string,
  fixTitle: string,
  state: ChangeState,
  output?: Record<string, unknown>
): Promise<void> {
  const update: Record<string, unknown> = { category, fix_title: fixTitle, change_state: state };
  if (state === "draft_returned") update.draft_returned_at = new Date().toISOString();
  if (state === "implemented") update.implemented_at = new Date().toISOString();
  const { error } = await supabase.from("fix_status").upsert(update, { onConflict: "category,fix_title" });
  if (error) throw new Error(`Failed to set change state: ${error.message}`);
  if (state !== "none") await recordAttemptStage(category, fixTitle, state, output);
}

/** Like setFixChangeState but never moves a fix backwards - for automatic
 *  events (a handoff being fetched, a ticket raised) that can arrive after the
 *  fix has already progressed. The attempt still records the event. */
export async function advanceFixChangeState(
  category: string,
  fixTitle: string,
  state: Exclude<ChangeState, "none">,
  output?: Record<string, unknown>
): Promise<void> {
  const { data } = await supabase
    .from("fix_status")
    .select("change_state")
    .eq("category", category)
    .eq("fix_title", fixTitle)
    .maybeSingle();
  const current = ((data?.change_state as ChangeState | undefined) ?? "none") as ChangeState;
  if (CHANGE_STATE_ORDER[state] > (CHANGE_STATE_ORDER[current] ?? 0)) await setFixChangeState(category, fixTitle, state, output);
  else await recordAttemptStage(category, fixTitle, state, output);
}

// ---------------------------------------------------------------------------
// Route attempts - every time a fix is worked through a route (agent draft,
// own LLM, activation team): which route, who owned it, how far it got and
// what it produced. Switching route closes the previous attempt as
// "superseded" instead of overwriting it, so the history is kept. Requires the
// fix_route_attempts migration; everything here is a no-op without it.
// ---------------------------------------------------------------------------

export type RouteAttemptStatus = "started" | "handoff_sent" | "draft_returned" | "implemented" | "superseded" | "abandoned";

export interface FixRouteAttempt {
  id: number;
  category: string;
  fix_title: string;
  fix_id: string | null;
  route: ExecutionRoute;
  owner_id: string | null;
  status: RouteAttemptStatus;
  /** References produced by this attempt: draft id, issue URL, ticket id, implementation reference. */
  output_json: string;
  started_at: string;
  handoff_sent_at: string | null;
  draft_returned_at: string | null;
  implemented_at: string | null;
  ended_at: string | null;
}

const ATTEMPT_ORDER: Record<RouteAttemptStatus, number> = {
  started: 0,
  handoff_sent: 1,
  draft_returned: 2,
  implemented: 3,
  superseded: -1,
  abandoned: -1,
};

export async function getFixIdForTitle(category: string, fixTitle: string): Promise<string> {
  const { data, error } = await supabase.from("fixes").select("fix_id").eq("category", category).eq("title", fixTitle).maybeSingle();
  return !error && data?.fix_id ? (data.fix_id as string) : deriveFixId(category, fixTitle);
}

async function currentRouteAttempt(category: string, fixTitle: string): Promise<FixRouteAttempt | null> {
  const { data, error } = await supabase
    .from("fix_route_attempts")
    .select("*")
    .eq("category", category)
    .eq("fix_title", fixTitle)
    .is("ended_at", null)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return error ? null : ((data as FixRouteAttempt | null) ?? null);
}

/** Starts an attempt on this route, closing a different open one as superseded.
 *  Choosing the route that is already current changes nothing. */
export async function recordRouteAttempt(category: string, fixTitle: string, route: ExecutionRoute): Promise<void> {
  const current = await currentRouteAttempt(category, fixTitle);
  if (current?.route === route) return;
  const now = new Date().toISOString();
  if (current) {
    await supabase.from("fix_route_attempts").update({ status: "superseded", ended_at: now }).eq("id", current.id);
  }
  const { data: st } = await supabase.from("fix_status").select("owner_id").eq("category", category).eq("fix_title", fixTitle).maybeSingle();
  await supabase.from("fix_route_attempts").insert({
    category,
    fix_title: fixTitle,
    fix_id: await getFixIdForTitle(category, fixTitle),
    route,
    owner_id: (st?.owner_id as string | null | undefined) ?? null,
    started_at: now,
  });
}

/** Advances the current attempt to a stage and merges any output references. */
export async function recordAttemptStage(
  category: string,
  fixTitle: string,
  stage: "handoff_sent" | "draft_returned" | "implemented",
  output?: Record<string, unknown>
): Promise<void> {
  let attempt = await currentRouteAttempt(category, fixTitle);
  if (!attempt) {
    const { data: st } = await supabase.from("fix_status").select("execution_route").eq("category", category).eq("fix_title", fixTitle).maybeSingle();
    const route = st?.execution_route as ExecutionRoute | null | undefined;
    if (!route) return;
    await recordRouteAttempt(category, fixTitle, route);
    attempt = await currentRouteAttempt(category, fixTitle);
    if (!attempt) return;
  }
  const now = new Date().toISOString();
  const update: Record<string, unknown> = {};
  if (ATTEMPT_ORDER[stage] > ATTEMPT_ORDER[attempt.status]) update.status = stage;
  const stamp = `${stage}_at` as "handoff_sent_at" | "draft_returned_at" | "implemented_at";
  if (!attempt[stamp]) update[stamp] = now;
  if (output && Object.keys(output).length > 0) {
    let merged: Record<string, unknown> = {};
    try {
      merged = JSON.parse(attempt.output_json || "{}");
    } catch {
      merged = {};
    }
    update.output_json = JSON.stringify({ ...merged, ...output });
  }
  if (Object.keys(update).length > 0) await supabase.from("fix_route_attempts").update(update).eq("id", attempt.id);
}

/** Merges output references (e.g. `{ sample: true }`) into the current attempt
 *  without moving its stage. */
export async function tagCurrentAttempt(category: string, fixTitle: string, output: Record<string, unknown>): Promise<void> {
  const attempt = await currentRouteAttempt(category, fixTitle);
  if (!attempt) return;
  let merged: Record<string, unknown> = {};
  try {
    merged = JSON.parse(attempt.output_json || "{}");
  } catch {
    merged = {};
  }
  await supabase.from("fix_route_attempts").update({ output_json: JSON.stringify({ ...merged, ...output }) }).eq("id", attempt.id);
}

// ---------------------------------------------------------------------------
// Workflow metrics - how far initiated fixes get and where they wait. Built
// from route attempts (started / handoff / draft / implemented stamps) and
// retests. Sample walkthrough fixes (attempt output { sample: true }) are
// counted separately, never mixed into the real numbers.
// ---------------------------------------------------------------------------

export type WorkflowStage = "started" | "handoff_sent" | "draft_returned" | "implemented" | "retested";

export interface WorkflowMetrics {
  initiated: number;
  sampleExcluded: number;
  reached: Record<WorkflowStage, number>;
  /** Share of initiated fixes that reached an implemented change / a retest (0-1). */
  implementedShare: number | null;
  retestedShare: number | null;
  /** Average days between consecutive stages, over fixes that reached both. */
  avgDays: { toHandoff: number | null; toDraft: number | null; toImplemented: number | null; toRetest: number | null };
  /** Fixes currently waiting at each stage (not yet at the next one). */
  stalled: { stage: WorkflowStage; count: number; oldestDays: number }[];
}

const STAGE_ORDER: WorkflowStage[] = ["started", "handoff_sent", "draft_returned", "implemented", "retested"];

export async function getWorkflowMetrics(category: string): Promise<WorkflowMetrics | null> {
  const { data: attemptRows, error } = await supabase.from("fix_route_attempts").select("*").eq("category", category);
  if (error) return null; // fix_route_attempts not migrated yet.
  const { data: retestRows } = await supabase
    .from("fix_retests")
    .select("fix_title, retest_computed_at")
    .eq("category", category)
    .not("retest_computed_at", "is", null);

  type Stamps = Partial<Record<WorkflowStage, number>>;
  const byFix = new Map<string, { stamps: Stamps; sample: boolean }>();
  const earliest = (cur: number | undefined, iso: string | null) => {
    if (!iso) return cur;
    const t = Date.parse(iso);
    return cur === undefined || t < cur ? t : cur;
  };
  for (const a of (attemptRows ?? []) as FixRouteAttempt[]) {
    const entry = byFix.get(a.fix_title) ?? { stamps: {}, sample: false };
    entry.stamps.started = earliest(entry.stamps.started, a.started_at);
    entry.stamps.handoff_sent = earliest(entry.stamps.handoff_sent, a.handoff_sent_at);
    entry.stamps.draft_returned = earliest(entry.stamps.draft_returned, a.draft_returned_at);
    entry.stamps.implemented = earliest(entry.stamps.implemented, a.implemented_at);
    if (a.output_json.includes('"sample":true')) entry.sample = true;
    byFix.set(a.fix_title, entry);
  }
  for (const r of retestRows ?? []) {
    const entry = byFix.get(r.fix_title as string);
    if (entry) entry.stamps.retested = earliest(entry.stamps.retested, r.retest_computed_at as string);
  }

  const real = [...byFix.values()].filter((f) => !f.sample);
  const reached = Object.fromEntries(STAGE_ORDER.map((s) => [s, real.filter((f) => f.stamps[s] !== undefined).length])) as Record<WorkflowStage, number>;
  const avg = (from: WorkflowStage, to: WorkflowStage): number | null => {
    const gaps = real
      .filter((f) => f.stamps[from] !== undefined && f.stamps[to] !== undefined)
      .map((f) => Math.max(0, (f.stamps[to]! - f.stamps[from]!) / 86_400_000));
    return gaps.length ? Math.round((gaps.reduce((a, b) => a + b, 0) / gaps.length) * 10) / 10 : null;
  };

  const now = Date.now();
  // A fix waits at the furthest stage it has reached (stages can be skipped,
  // e.g. an implemented change that never recorded a handoff).
  const furthest = (f: { stamps: Stamps }): WorkflowStage => [...STAGE_ORDER].reverse().find((s) => f.stamps[s] !== undefined) ?? "started";
  const stalled = STAGE_ORDER.slice(0, -1)
    .map((stage) => {
      const waiting = real.filter((f) => furthest(f) === stage);
      const oldest = waiting.reduce((max, f) => Math.max(max, (now - f.stamps[stage]!) / 86_400_000), 0);
      return { stage, count: waiting.length, oldestDays: Math.round(oldest) };
    })
    .filter((s) => s.count > 0);

  return {
    initiated: real.length,
    sampleExcluded: byFix.size - real.length,
    reached,
    implementedShare: real.length ? reached.implemented / real.length : null,
    retestedShare: real.length ? reached.retested / real.length : null,
    avgDays: {
      toHandoff: avg("started", "handoff_sent"),
      toDraft: avg("handoff_sent", "draft_returned"),
      toImplemented: avg("draft_returned", "implemented"),
      toRetest: avg("implemented", "retested"),
    },
    stalled,
  };
}

/** Every attempt on a fix, newest first. */
export async function listRouteAttempts(category: string, fixTitle: string): Promise<FixRouteAttempt[]> {
  const { data, error } = await supabase
    .from("fix_route_attempts")
    .select("*")
    .eq("category", category)
    .eq("fix_title", fixTitle)
    .order("started_at", { ascending: false });
  if (error) throw new Error(`Failed to list route attempts: ${error.message}`);
  return (data ?? []) as FixRouteAttempt[];
}

// ---------------------------------------------------------------------------
// Activation requests - tracked tickets for the "AgentSq activation team"
// route (see db/supabase-migration.sql). Replaces the email-only escalation
// with a real record an admin can own, work, and resolve against the fix.
// ---------------------------------------------------------------------------

export type ActivationStatus = "open" | "in_progress" | "resolved";

export interface ActivationRequest {
  id: number;
  category: string;
  fix_title: string;
  requester_email: string | null;
  urgency: "low" | "medium" | "high";
  message: string | null;
  status: ActivationStatus;
  owner_id: string | null;
  deliverable_note: string | null;
  /** Stable fix id, so a ticket still points at the right fix after the fix is retitled. */
  fix_id: string | null;
  /** Observed evidence and what was already tried, captured when the request was made. */
  evidence: string | null;
  prior_attempts: string | null;
  blockers: string | null;
  next_step: string | null;
  /** Proof the team's deliverable is live (a URL, PR or commit), required to resolve. */
  completion_evidence: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
}

const URGENCY_RANK: Record<"low" | "medium" | "high", number> = { low: 0, medium: 1, high: 2 };

const ACTIVATION_EXTRA_COLUMNS = ["fix_id", "evidence", "prior_attempts", "blockers", "next_step", "completion_evidence"];

function mentionsExtraActivationColumn(message: string | undefined): boolean {
  return !!message && ACTIVATION_EXTRA_COLUMNS.some((c) => message.includes(c));
}

/** Idempotent on purpose: repeating "Call in the cavalry" on a fix that
 *  already has an open or in_progress ticket updates that same ticket
 *  (bumping urgency if the new request is more urgent, appending the new
 *  message) instead of creating a second, duplicate task for the same
 *  work. */
export async function createActivationRequest(input: {
  category: string;
  fixTitle: string;
  requesterEmail?: string;
  urgency: "low" | "medium" | "high";
  message?: string;
  evidence?: string;
  priorAttempts?: string;
}): Promise<number> {
  const { data: existing } = await supabase
    .from("activation_requests")
    .select("id, urgency, message")
    .eq("category", input.category)
    .eq("fix_title", input.fixTitle)
    .in("status", ["open", "in_progress"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const extras: Record<string, unknown> = {};
  if (input.evidence) extras.evidence = input.evidence;
  if (input.priorAttempts) extras.prior_attempts = input.priorAttempts;
  const fixId = await getFixIdForTitle(input.category, input.fixTitle);

  if (existing) {
    const mergedUrgency = URGENCY_RANK[input.urgency] > URGENCY_RANK[existing.urgency as "low" | "medium" | "high"] ? input.urgency : existing.urgency;
    const mergedMessage = input.message
      ? [existing.message, input.message].filter(Boolean).join("\n---\n")
      : existing.message;
    const base = { urgency: mergedUrgency, message: mergedMessage, updated_at: new Date().toISOString() };
    let { error } = await supabase.from("activation_requests").update({ ...base, ...extras }).eq("id", existing.id);
    if (error && mentionsExtraActivationColumn(error.message)) {
      ({ error } = await supabase.from("activation_requests").update(base).eq("id", existing.id));
    }
    if (error) throw new Error(`Failed to update existing activation request: ${error.message}`);
    await advanceFixChangeState(input.category, input.fixTitle, "handoff_sent", { activation_request_id: existing.id });
    return existing.id as number;
  }

  const baseRow = {
    category: input.category,
    fix_title: input.fixTitle,
    requester_email: input.requesterEmail || null,
    urgency: input.urgency,
    message: input.message || null,
  };
  let { data, error } = await supabase.from("activation_requests").insert({ ...baseRow, ...extras, fix_id: fixId }).select("id").single();
  if (error && mentionsExtraActivationColumn(error.message)) {
    ({ data, error } = await supabase.from("activation_requests").insert(baseRow).select("id").single());
  }
  if (error || !data) throw new Error(`Failed to create activation request: ${error?.message}`);
  await setFixExecutionRoute(input.category, input.fixTitle, "activation");
  await advanceFixChangeState(input.category, input.fixTitle, "handoff_sent", { activation_request_id: data.id });
  return data.id as number;
}

export async function listActivationRequests(category: string, fixTitle?: string): Promise<ActivationRequest[]> {
  let query = supabase.from("activation_requests").select("*").eq("category", category).order("created_at", { ascending: false });
  if (fixTitle) query = query.eq("fix_title", fixTitle);
  const { data, error } = await query;
  if (error) throw new Error(`Failed to load activation requests: ${error.message}`);
  return (data ?? []) as ActivationRequest[];
}

export async function updateActivationRequest(
  id: number,
  updates: {
    status?: ActivationStatus;
    ownerId?: string | null;
    deliverableNote?: string;
    blockers?: string;
    nextStep?: string;
    completionEvidence?: string;
  }
): Promise<ActivationRequest> {
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (updates.status) {
    update.status = updates.status;
    if (updates.status === "resolved") update.resolved_at = new Date().toISOString();
  }
  if (updates.ownerId !== undefined) update.owner_id = updates.ownerId;
  if (updates.deliverableNote !== undefined) update.deliverable_note = updates.deliverableNote;
  if (updates.blockers !== undefined) update.blockers = updates.blockers || null;
  if (updates.nextStep !== undefined) update.next_step = updates.nextStep || null;
  if (updates.completionEvidence !== undefined) update.completion_evidence = updates.completionEvidence || null;
  const { data, error } = await supabase.from("activation_requests").update(update).eq("id", id).select("*").single();
  if (error || !data) {
    throw new Error(
      mentionsExtraActivationColumn(error?.message)
        ? "Blockers, next step and completion evidence need the latest database migration to be applied."
        : `Failed to update activation request: ${error?.message}`
    );
  }
  const request = data as ActivationRequest;
  // A resolved ticket with proof the deliverable is live means the change is done.
  if (updates.status === "resolved" && request.completion_evidence) {
    await setFixChangeState(request.category, request.fix_title, "implemented");
  }
  return request;
}

export async function getActivationRequest(id: number): Promise<ActivationRequest | null> {
  const { data, error } = await supabase.from("activation_requests").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(`Failed to load activation request: ${error.message}`);
  return (data as ActivationRequest | null) ?? null;
}

/** Every ticket across customers for the team's queue, open work first. */
export async function listActivationQueue(): Promise<(ActivationRequest & { brand: string })[]> {
  const { data, error } = await supabase
    .from("activation_requests")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(300);
  if (error) throw new Error(`Failed to load the activation queue: ${error.message}`);
  const rows = (data ?? []) as ActivationRequest[];
  const slugs = [...new Set(rows.map((r) => r.category))];
  const brands = new Map<string, string>();
  if (slugs.length > 0) {
    const { data: cats } = await supabase.from("categories").select("slug, brand").in("slug", slugs);
    for (const c of cats ?? []) brands.set(c.slug as string, c.brand as string);
  }
  const rank = { open: 0, in_progress: 1, resolved: 2 } as const;
  return rows
    .map((r) => ({ ...r, brand: brands.get(r.category) ?? r.category }))
    .sort((a, b) => rank[a.status] - rank[b.status]);
}

// ---------------------------------------------------------------------------
// Fix retests - before/after visibility comparison linked to a fix (see
// db/supabase-migration.sql and lib/fixRetest.ts). Starting a retest
// snapshots the fix's questions as measured before the change went live
// (fix_status.implemented_at); comparing measures the same questions from
// the latest run after it went live - scheduled or an on-demand rerun - and
// reports improved / no_change / regressed against that baseline.
// Retests started before baseline_json existed keep the old category-wide
// metrics_snapshots comparison.
// ---------------------------------------------------------------------------

export type RetestResult = "pending" | "improved" | "no_change" | "regressed";

export interface FixRetest {
  id: number;
  category: string;
  fix_title: string;
  baseline_computed_at: string | null;
  baseline_brand_seen_pct: number | null;
  retest_computed_at: string | null;
  retest_brand_seen_pct: number | null;
  result: RetestResult;
  notes: string | null;
  created_at: string;
  rerun_requested_at: string | null;
  question_ids_json: string | null;
  change_live_at: string | null;
  change_reference: string | null;
  baseline_run_id: string | null;
  retest_run_id: string | null;
  baseline_json: string | null;
  retest_json: string | null;
  comparison_json: string | null;
}

/** A retest request that can't go ahead for a reason the caller can fix
 *  (nothing measured yet, change not live yet) - routes answer 409. */
export class RetestUnavailableError extends Error {}

/** The change went live too recently for a fair retest (IMP-06): the caller
 *  shows the warning and can start anyway with confirmed: true. */
export class RetestNeedsConfirmError extends RetestUnavailableError {}

const STILL_PENDING = "The retest stays pending until a new run measures this fix's questions.";

async function getLatestMetricsSnapshot(category: string): Promise<MetricsSnapshot | null> {
  const { data, error } = await supabase
    .from("metrics_snapshots")
    .select("computed_at, n_sessions, brand_first_pct, brand_seen_pct, n_sites_read")
    .eq("category", category)
    .order("computed_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Failed to load latest metrics snapshot for ${category}: ${error.message}`);
  return data ?? null;
}

/** Measures the fix's questions on one side of the moment the change went
 *  live, from whatever sessions are synced right now. */
async function measureFixQuestions(
  category: string,
  questionIds: string[],
  liveAt: string,
  side: "before" | "after"
): Promise<RetestMeasurement | null> {
  const sessions = await fetchAllRows<CandidateSession>((from, to) => {
    let query = supabase
      .from("sessions")
      .select("session_id, question_id, vertical, repeat_index, run_id, asked_at")
      .eq("category", category);
    if (questionIds.length > 0) query = query.in("question_id", questionIds);
    return query.order("session_id").range(from, to);
  });
  const picked = pickMeasurementSessions(sessions, questionIds, liveAt, side);
  if (!picked) return null;

  const { data: brand, error: brandError } = await supabase
    .from("entities")
    .select("id")
    .eq("category", category)
    .eq("role", "brand")
    .maybeSingle();
  if (brandError) throw new Error(`Failed to load the brand entity for ${category}: ${brandError.message}`);
  const brandId = (brand?.id as string | undefined) ?? null;

  const sessionIds = picked.sessions.map((session) => session.session_id);
  const mentions: { session_id: string; entity_id: string | null; position: number; framing: string }[] = [];
  for (let i = 0; i < sessionIds.length; i += 200) {
    const { data, error } = await supabase
      .from("mentions")
      .select("session_id, entity_id, position, framing")
      .eq("category", category)
      .in("session_id", sessionIds.slice(i, i + 200));
    if (error) throw new Error(`Failed to load mentions for the retest: ${error.message}`);
    mentions.push(...((data ?? []) as typeof mentions));
  }

  const { data: run, error: runError } = await supabase
    .from("runs")
    .select("run_id, is_legacy, config_json, control_set, control_question_ids_json")
    .eq("run_id", picked.run_id)
    .maybeSingle();
  if (runError) throw new Error(`Failed to load run ${picked.run_id}: ${runError.message}`);

  let control: RetestMeasurement["control"] = null;
  const controlIds: string[] = JSON.parse((run?.control_question_ids_json as string) || "[]");
  if (run?.control_set && controlIds.length > 0) {
    const { data: cached } = await supabase
      .from("metrics_cache")
      .select("value_json")
      .eq("category", category)
      .eq("key", `run:${picked.run_id}`)
      .maybeSingle();
    const mean = cached ? (JSON.parse(cached.value_json as string) as RunMetrics).control.overall?.brand_seen.mean : null;
    if (typeof mean === "number") control = { set_name: run.control_set as string, question_ids: controlIds, brand_seen_mean: mean };
  }

  const outcomes: SessionOutcome[] = picked.sessions.map((session) => {
    const rows = mentions.filter((mention) => mention.session_id === session.session_id && brandId !== null && mention.entity_id === brandId);
    return {
      session_id: session.session_id,
      question_id: session.question_id,
      vertical: session.vertical,
      repeat_index: session.repeat_index ?? 1,
      asked_at: session.asked_at,
      seen: rows.length > 0,
      first: rows.some((mention) => mention.position === 1 && mention.framing === "recommended"),
    };
  });
  const askedTimes = outcomes.map((o) => o.asked_at).sort();
  let config: Record<string, unknown> = {};
  try {
    config = JSON.parse((run?.config_json as string) || "{}");
  } catch {
    config = {};
  }
  return {
    run_id: picked.run_id,
    is_legacy: Boolean(run?.is_legacy),
    config,
    measured_from: askedTimes[0],
    measured_to: askedTimes[askedTimes.length - 1],
    control,
    outcomes,
  };
}

/** When the change went live and where, from the fix's implementation record. */
async function getChangeLive(category: string, fixTitle: string): Promise<{ liveAt: string; reference: string | null }> {
  const { data: status, error } = await supabase
    .from("fix_status")
    .select("implemented_at, issue_url")
    .eq("category", category)
    .eq("fix_title", fixTitle)
    .maybeSingle();
  if (error) throw new Error(`Failed to load the fix's change state: ${error.message}`);
  if (!status?.implemented_at) {
    throw new RetestUnavailableError("Mark the change as implemented first, so the retest knows when it went live.");
  }
  let reference = (status.issue_url as string | null) ?? null;
  const { data: applied } = await supabase
    .from("fix_drafts")
    .select("applied_reference")
    .eq("category", category)
    .eq("fix_title", fixTitle)
    .not("applied_at", "is", null)
    .order("applied_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (applied?.applied_reference) reference = applied.applied_reference as string;
  return { liveAt: status.implemented_at as string, reference };
}

async function getFixQuestionIds(category: string, fixTitle: string): Promise<string[]> {
  const { data, error } = await supabase
    .from("fixes")
    .select("linked_question_ids_json")
    .eq("category", category)
    .eq("title", fixTitle)
    .maybeSingle();
  if (error) throw new Error(`Failed to load the fix's linked questions: ${error.message}`);
  return JSON.parse((data?.linked_question_ids_json as string) || "[]");
}


/** warnFirst: refuse with RetestNeedsConfirmError while the change is too new
 *  to measure fairly, so a person sees the warning before the retest runs. */
export async function startFixRetest(category: string, fixTitle: string, opts: { warnFirst?: boolean } = {}): Promise<FixRetest> {
  const { liveAt, reference } = await getChangeLive(category, fixTitle);
  const warning = opts.warnFirst ? startWarning(liveAt) : null;
  if (warning) throw new RetestNeedsConfirmError(warning);
  const questionIds = await getFixQuestionIds(category, fixTitle);
  const baseline = await measureFixQuestions(category, questionIds, liveAt, "before");
  if (!baseline) {
    throw new RetestUnavailableError(
      `Nothing measured ${questionIds.length > 0 ? "this fix's questions" : "this category"} before the change went live on ${new Date(liveAt).toLocaleDateString()}, so there's no baseline to compare against.`
    );
  }
  const { data, error } = await supabase
    .from("fix_retests")
    .insert({
      category,
      fix_title: fixTitle,
      baseline_computed_at: baseline.measured_to,
      // A 0-1 fraction, like metrics snapshots and every screen that shows it.
      baseline_brand_seen_pct: measureScope("baseline", baseline.outcomes).brand_seen.mean,
      result: "pending",
      question_ids_json: JSON.stringify(questionIds),
      change_live_at: liveAt,
      change_reference: reference,
      baseline_run_id: baseline.run_id,
      baseline_json: JSON.stringify(baseline),
    })
    .select("*")
    .single();
  if (error) throw new Error(`Failed to start retest: ${error.message}`);
  return data as FixRetest;
}

/** The old category-wide comparison, for retests started before the fix's
 *  own questions were recorded. classifyRetest applies the 1-point noise
 *  floor. */
async function compareCategorySnapshot(row: FixRetest): Promise<FixRetest> {
  const snapshot = await getLatestMetricsSnapshot(row.category);
  if (!snapshot) throw new RetestUnavailableError("No metrics snapshot available yet to compare against.");

  const check = checkRetest({
    change_live_at: row.change_live_at,
    baseline_computed_at: row.baseline_computed_at,
    retest_computed_at: snapshot.computed_at,
    baseline_run_id: null,
    retest_run_id: null,
  });
  if (!check.reportable) throw new RetestUnavailableError(`${check.problems.join(" ")} ${STILL_PENDING}`);

  const baseline = row.baseline_brand_seen_pct ?? 0;
  const result: RetestResult = classifyRetest(baseline, snapshot.brand_seen_pct);

  const { data, error } = await supabase
    .from("fix_retests")
    .update({ retest_computed_at: snapshot.computed_at, retest_brand_seen_pct: snapshot.brand_seen_pct, result })
    .eq("id", row.id)
    .select("*")
    .single();
  if (error) throw new Error(`Failed to record retest comparison: ${error.message}`);
  return data as FixRetest;
}

export async function getFixRetest(retestId: number): Promise<FixRetest | null> {
  const { data, error } = await supabase.from("fix_retests").select("*").eq("id", retestId).maybeSingle();
  if (error) throw new Error(`Failed to load retest: ${error.message}`);
  return (data as FixRetest | null) ?? null;
}

export async function compareFixRetest(retestId: number, expectedCategory?: string): Promise<FixRetest> {
  const row = await getFixRetest(retestId);
  // Same answer for "missing" and "another category's", so ids can't be probed.
  if (!row || (expectedCategory && row.category !== expectedCategory)) throw new Error("Retest not found");
  if (!row.baseline_json || !row.change_live_at) return compareCategorySnapshot(row);

  const baseline = JSON.parse(row.baseline_json) as RetestMeasurement;
  const questionIds: string[] = JSON.parse(row.question_ids_json || "[]");
  const retest = await measureFixQuestions(row.category, questionIds, row.change_live_at, "after");
  if (!retest) {
    throw new RetestUnavailableError(
      `No run has measured this fix's questions since the change went live on ${new Date(row.change_live_at).toLocaleDateString()}. Request an on-demand rerun or wait for the next scheduled run.`
    );
  }
  const check = checkRetest({
    change_live_at: row.change_live_at,
    baseline_computed_at: baseline.measured_to,
    retest_computed_at: retest.measured_to,
    baseline_run_id: baseline.run_id,
    retest_run_id: retest.run_id,
    retest_measured_from: retest.measured_from,
    baseline_session_ids: baseline.outcomes.map((o) => o.session_id),
    retest_session_ids: retest.outcomes.map((o) => o.session_id),
  });
  if (!check.reportable) throw new RetestUnavailableError(`${check.problems.join(" ")} ${STILL_PENDING}`);
  const comparison = compareMeasurements(baseline, retest);
  const { data, error } = await supabase
    .from("fix_retests")
    .update({
      retest_computed_at: retest.measured_to,
      retest_brand_seen_pct: comparison.retest.brand_seen.mean,
      result: comparison.result,
      retest_run_id: retest.run_id,
      retest_json: JSON.stringify(retest),
      comparison_json: JSON.stringify(comparison),
    })
    .eq("id", retestId)
    .select("*")
    .single();
  if (error) throw new Error(`Failed to record retest comparison: ${error.message}`);
  // IMP-08: only a real result gets this far (IMP-06 refuses the rest).
  const { notifyFixEvent } = await import("./fixNotify");
  const words: Record<string, string> = { improved: "Improved", no_change: "No material change", regressed: "Regressed" };
  await notifyFixEvent({
    category: row.category,
    fixTitle: row.fix_title,
    kind: "retest_finished",
    eventKey: `retest:${row.id}`,
    summary: `${words[comparison.result] ?? comparison.result}. ${comparison.reason}`,
  });
  return data as FixRetest;
}

export async function listFixRetests(category: string, fixTitle: string): Promise<FixRetest[]> {
  const { data, error } = await supabase
    .from("fix_retests")
    .select("*")
    .eq("category", category)
    .eq("fix_title", fixTitle)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`Failed to load retests: ${error.message}`);
  return (data ?? []) as FixRetest[];
}

/** Flags the fix's current pending retest (starting one if none exists)
 *  as waiting on a real rerun of just its linked questions - scripts/
 *  retest-runner.ts polls for rows with rerun_requested_at set and
 *  retest_computed_at still null, runs runner/run.ts --questions <ids>
 *  for exactly this fix, then compares via compareFixRetest(). */
export async function requestFixRerun(category: string, fixTitle: string, opts: { warnFirst?: boolean } = {}): Promise<FixRetest> {
  if (opts.warnFirst) {
    const warning = startWarning((await getChangeLive(category, fixTitle)).liveAt);
    if (warning) throw new RetestNeedsConfirmError(warning);
  }
  const existing = await listFixRetests(category, fixTitle);
  const pending = existing.find((r) => r.result === "pending" && !r.retest_computed_at);
  const target = pending ?? (await startFixRetest(category, fixTitle));
  const { data, error } = await supabase
    .from("fix_retests")
    .update({ rerun_requested_at: new Date().toISOString() })
    .eq("id", target.id)
    .select("*")
    .single();
  if (error) throw new Error(`Failed to request a rerun: ${error.message}`);
  return data as FixRetest;
}

/** Every pending-rerun request across every category - what scripts/
 *  retest-runner.ts fetches and works through each time it's invoked. */
export async function listPendingRerunRequests(): Promise<FixRetest[]> {
  const { data, error } = await supabase
    .from("fix_retests")
    .select("*")
    .not("rerun_requested_at", "is", null)
    .is("retest_computed_at", null)
    .order("rerun_requested_at", { ascending: true });
  if (error) throw new Error(`Failed to load pending rerun requests: ${error.message}`);
  return (data ?? []) as FixRetest[];
}

/** Every retest still waiting on a comparison that has a stored baseline -
 *  what the scheduled pipeline compares after each run, so a scheduled
 *  rerun that covers a fix's questions completes its retest too. */
export async function listPendingRetests(): Promise<FixRetest[]> {
  const { data, error } = await supabase
    .from("fix_retests")
    .select("*")
    .eq("result", "pending")
    .not("baseline_json", "is", null)
    .order("created_at", { ascending: true });
  if (error) throw new Error(`Failed to load pending retests: ${error.message}`);
  return (data ?? []) as FixRetest[];
}

export interface FixRevision {
  id: number;
  category: string;
  fix_title: string;
  action: string;
  why: string | null;
  model_urls_json: string;
  uplift_estimate: string | null;
  surface_tag: string | null;
  superseded_at: string;
}

export async function listFixRevisions(category: string, fixTitle: string): Promise<FixRevision[]> {
  const { data, error } = await supabase
    .from("fix_revisions")
    .select("*")
    .eq("category", category)
    .eq("fix_title", fixTitle)
    .order("superseded_at", { ascending: false });
  if (error) throw new Error(`Failed to load fix revisions: ${error.message}`);
  return (data ?? []) as FixRevision[];
}

/** Category-wide retest funnel for Analytics - "what share of fixes that
 *  started a retest actually got compared, and with what result" - not
 *  scoped to one fix like listFixRetests above. */
export async function getFixRetestFunnel(category: string): Promise<Record<RetestResult, number>> {
  const { data, error } = await supabase
    .from("fix_retests")
    .select("result, change_live_at, baseline_computed_at, retest_computed_at, baseline_run_id, retest_run_id")
    .eq("category", category);
  if (error) throw new Error(`Failed to load retest funnel for ${category}: ${error.message}`);
  const out: Record<RetestResult, number> = { pending: 0, improved: 0, no_change: 0, regressed: 0 };
  for (const row of data ?? []) {
    // A stored result that compared the data with itself (IMP-06) still waits on a real retest.
    const result = checkRetest(row as Parameters<typeof checkRetest>[0]).reportable ? (row.result as RetestResult) : "pending";
    if (result in out) out[result]++;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Dashboard pins - saved views for the Analytics "Dashboards" section
// ---------------------------------------------------------------------------

export interface DashboardPin {
  id: string;
  category: string;
  label: string;
  created_at: string;
}

export async function listDashboardPins(category?: string): Promise<DashboardPin[]> {
  let query = supabase.from("dashboard_pins").select("id, category, label, created_at").order("created_at", { ascending: false });
  if (category) query = query.eq("category", category);
  const { data, error } = await query;
  if (error) throw new Error(`Failed to list dashboard pins: ${error.message}`);
  return data ?? [];
}

export async function createDashboardPin(category: string, label: string): Promise<DashboardPin> {
  const { data, error } = await supabase
    .from("dashboard_pins")
    .insert({ category, label })
    .select("id, category, label, created_at")
    .single();
  if (error || !data) throw new Error(`Failed to pin dashboard: ${error?.message}`);
  return data;
}

export async function deleteDashboardPin(id: string): Promise<void> {
  const { error } = await supabase.from("dashboard_pins").delete().eq("id", id);
  if (error) throw new Error(`Failed to remove dashboard pin: ${error.message}`);
}

export async function getDashboardPinCategory(id: string): Promise<string | null> {
  const { data, error } = await supabase.from("dashboard_pins").select("category").eq("id", id).maybeSingle();
  if (error) throw new Error(`Failed to look up dashboard pin: ${error.message}`);
  return (data?.category as string | undefined) ?? null;
}

// ---------------------------------------------------------------------------
// Category preferences - cross-session "memory" (tone, priority competitors)
// Context Manager folds into every system prompt for a category.
// ---------------------------------------------------------------------------

/** Who may approve a fix draft for publishing: the customer's own users
 *  (default), or also the AgentSq team on the customer's behalf. */
export type ApprovalMode = "customer" | "agentsq_team";

export interface CategoryPreferences {
  tone: string | null;
  priority_competitors: string | null;
  notes: string | null;
  /** Rules on what may be published (claims to avoid, review requirements).
   *  Always null until the publishing_constraints migration is applied. */
  publishing_constraints: string | null;
  /** Always "customer" until the approval_mode migration is applied. */
  approval_mode: ApprovalMode;
  updated_at: string;
}

const PREFERENCE_SELECTS = [
  "tone, priority_competitors, notes, publishing_constraints, approval_mode, updated_at",
  "tone, priority_competitors, notes, publishing_constraints, updated_at",
  "tone, priority_competitors, notes, updated_at",
];

export async function getCategoryPreferences(category: string): Promise<CategoryPreferences | null> {
  // Newest column set first, falling back to what an un-migrated database has.
  for (const columns of PREFERENCE_SELECTS) {
    const res = await supabase.from("category_preferences").select(columns).eq("category", category).maybeSingle();
    if (res.error) continue;
    if (!res.data) return null;
    const row = res.data as unknown as Partial<CategoryPreferences> & { updated_at: string };
    return {
      tone: row.tone ?? null,
      priority_competitors: row.priority_competitors ?? null,
      notes: row.notes ?? null,
      publishing_constraints: row.publishing_constraints ?? null,
      approval_mode: row.approval_mode === "agentsq_team" ? "agentsq_team" : "customer",
      updated_at: row.updated_at,
    };
  }
  return null;
}

export async function saveCategoryPreferences(
  category: string,
  prefs: { tone?: string; priorityCompetitors?: string; notes?: string; publishingConstraints?: string; approvalMode?: ApprovalMode }
): Promise<void> {
  const row: Record<string, unknown> = {
    category,
    tone: prefs.tone ?? null,
    priority_competitors: prefs.priorityCompetitors ?? null,
    notes: prefs.notes ?? null,
    updated_at: new Date().toISOString(),
  };
  // Optional columns are only written when supplied, so saving the other
  // preferences keeps working before their migration exists, and a caller
  // that omits one never wipes a stored value.
  if (prefs.publishingConstraints !== undefined) row.publishing_constraints = prefs.publishingConstraints || null;
  if (prefs.approvalMode !== undefined) row.approval_mode = prefs.approvalMode;
  const { error } = await supabase.from("category_preferences").upsert(row, { onConflict: "category" });
  if (!error) return;

  const optional = ["publishing_constraints", "approval_mode"].filter((c) => c in row);
  if (optional.length > 0) {
    // Columns not migrated yet. Dropping an empty/default value is safe;
    // silently dropping a real one is not.
    const real = optional.filter((c) => (c === "approval_mode" ? row[c] !== "customer" : !!row[c]));
    if (real.length > 0) {
      throw new Error("That setting can't be saved until the latest database migration has been applied.");
    }
    for (const c of optional) delete row[c];
    const retry = await supabase.from("category_preferences").upsert(row, { onConflict: "category" });
    if (!retry.error) return;
    throw new Error(`Failed to save preferences: ${retry.error.message}`);
  }
  throw new Error(`Failed to save preferences: ${error.message}`);
}

// ---------------------------------------------------------------------------
// Fix drafts - every draft/revision of a fix's content, with who approved it
// and what implementation it was applied as (see fix_drafts in
// db/supabase-migration.sql). Requires that migration; callers that must
// keep working without it wrap these in try/catch.
// ---------------------------------------------------------------------------

export interface FixDraft {
  id: number;
  category: string;
  fix_title: string;
  version: number;
  body: string;
  feedback: string | null;
  route: string | null;
  created_by: string | null;
  created_at: string;
  approved_at: string | null;
  approved_by: string | null;
  applied_at: string | null;
  applied_reference: string | null;
}

const FIX_DRAFT_COLUMNS =
  "id, category, fix_title, version, body, feedback, route, created_by, created_at, approved_at, approved_by, applied_at, applied_reference";

/** Stores a new draft as the next version for this fix. Every revision is a
 *  new row (never an edit), so approving v2 can't silently approve v3. */
export async function saveFixDraft(
  category: string,
  fixTitle: string,
  body: string,
  opts: { feedback?: string; route?: string; createdBy?: string } = {}
): Promise<FixDraft> {
  const { data: latest, error: latestError } = await supabase
    .from("fix_drafts")
    .select("version")
    .eq("category", category)
    .eq("fix_title", fixTitle)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (latestError) throw new Error(`Failed to read draft versions: ${latestError.message}`);
  const version = ((latest?.version as number | undefined) ?? 0) + 1;
  const { data, error } = await supabase
    .from("fix_drafts")
    .insert({
      category,
      fix_title: fixTitle,
      version,
      body,
      feedback: opts.feedback || null,
      route: opts.route ?? null,
      created_by: opts.createdBy ?? null,
    })
    .select(FIX_DRAFT_COLUMNS)
    .single();
  if (error || !data) throw new Error(`Failed to save draft: ${error?.message}`);
  return data as FixDraft;
}

/** Newest first. */
export async function listFixDrafts(category: string, fixTitle: string, limit = 10): Promise<FixDraft[]> {
  const { data, error } = await supabase
    .from("fix_drafts")
    .select(FIX_DRAFT_COLUMNS)
    .eq("category", category)
    .eq("fix_title", fixTitle)
    .order("version", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`Failed to list drafts: ${error.message}`);
  return (data ?? []) as FixDraft[];
}

export async function getFixDraft(id: number): Promise<FixDraft | null> {
  const { data, error } = await supabase.from("fix_drafts").select(FIX_DRAFT_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(`Failed to load draft: ${error.message}`);
  return (data as FixDraft | null) ?? null;
}

/** A person approving this exact version for publishing. */
export async function approveFixDraft(id: number, approver: string): Promise<FixDraft> {
  const { data, error } = await supabase
    .from("fix_drafts")
    .update({ approved_at: new Date().toISOString(), approved_by: approver })
    .eq("id", id)
    .select(FIX_DRAFT_COLUMNS)
    .single();
  if (error || !data) throw new Error(`Failed to approve draft: ${error?.message}`);
  return data as FixDraft;
}

/** Records where an approved draft was actually applied (a URL, PR, commit,
 *  or short description) and moves the fix to change_state=implemented. */
export async function recordDraftApplication(id: number, reference: string): Promise<FixDraft> {
  const { data, error } = await supabase
    .from("fix_drafts")
    .update({ applied_at: new Date().toISOString(), applied_reference: reference })
    .eq("id", id)
    .select(FIX_DRAFT_COLUMNS)
    .single();
  if (error || !data) throw new Error(`Failed to record implementation: ${error?.message}`);
  const draft = data as FixDraft;
  await setFixChangeState(draft.category, draft.fix_title, "implemented", {
    implementation_reference: reference,
    draft_id: draft.id,
    draft_version: draft.version,
  });
  return draft;
}

// ---------------------------------------------------------------------------
// Project <-> chat session linking - a project's detail page lists every
// conversation filed under it (see chat_sessions.project_id).
// ---------------------------------------------------------------------------

export async function getProjectSessions(projectId: string) {
  const { data, error } = await supabase
    .from("chat_sessions")
    .select("id, title, created_at, updated_at")
    .eq("project_id", projectId)
    .order("updated_at", { ascending: false });
  if (error) throw new Error(`Failed to list project sessions: ${error.message}`);
  return data ?? [];
}

export async function setChatSessionProject(sessionId: string, projectId: string | null): Promise<void> {
  const { error } = await supabase.from("chat_sessions").update({ project_id: projectId }).eq("id", sessionId);
  if (error) throw new Error(`Failed to link session to project: ${error.message}`);
}


// ---------------------------------------------------------------------------
// Category study requests (T-14) - submitted from the public website's form
// through app/api/public/study-request.
// ---------------------------------------------------------------------------

/** How many study requests one IP may send per hour before being refused. */
export const STUDY_REQUESTS_PER_HOUR = 5;

export async function countRecentStudyRequests(ipHash: string, sinceIso: string): Promise<number> {
  const { count, error } = await supabase
    .from("study_requests")
    .select("id", { count: "exact", head: true })
    .eq("ip_hash", ipHash)
    .gte("created_at", sinceIso);
  if (error) throw new Error(`Failed to count study requests: ${error.message}`);
  return count ?? 0;
}

export async function insertStudyRequest(row: {
  full_name: string;
  email: string;
  company: string;
  website: string;
  category: string;
  competitors: string;
  questions: string;
  origin: string | null;
  ip_hash: string | null;
}): Promise<number> {
  const { data, error } = await supabase
    .from("study_requests")
    .insert({
      ...row,
      website: row.website || null,
      competitors: row.competitors || null,
      questions: row.questions || null,
    })
    .select("id")
    .single();
  if (error) throw new Error(`Failed to store study request: ${error.message}`);
  return data.id as number;
}

export async function markStudyRequestEmailed(id: number): Promise<void> {
  const { error } = await supabase.from("study_requests").update({ emailed_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error(`Failed to mark study request ${id} emailed: ${error.message}`);
}

// ---------------------------------------------------------------------------
// Access requests (J-05) - submitted from the public website's Request access
// form through app/api/public/access-request.
// ---------------------------------------------------------------------------

/** How many access requests one IP may send per hour before being refused. */
export const ACCESS_REQUESTS_PER_HOUR = 5;

export async function countRecentAccessRequests(ipHash: string, sinceIso: string): Promise<number> {
  const { count, error } = await supabase
    .from("access_requests")
    .select("id", { count: "exact", head: true })
    .eq("ip_hash", ipHash)
    .gte("created_at", sinceIso);
  if (error) throw new Error(`Failed to count access requests: ${error.message}`);
  return count ?? 0;
}

export async function insertAccessRequest(row: {
  full_name: string;
  email: string;
  company: string;
  website: string;
  note: string;
  origin: string | null;
  ip_hash: string | null;
}): Promise<number> {
  const { data, error } = await supabase
    .from("access_requests")
    .insert({ ...row, website: row.website || null, note: row.note || null })
    .select("id")
    .single();
  if (error) throw new Error(`Failed to store access request: ${error.message}`);
  return data.id as number;
}

export async function markAccessRequestEmailed(id: number): Promise<void> {
  const { error } = await supabase.from("access_requests").update({ emailed_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error(`Failed to mark access request ${id} emailed: ${error.message}`);
}

// Admin side of access requests (J-07, ADM-04): list them, read one, and
// record what the team did with it. team_note needs its migration; until it
// is applied, reads fall back to the columns without it.
const ACCESS_REQUEST_BASE_COLUMNS = "id, full_name, email, company, website, note, status, category, emailed_at, invited_at, created_at";
const ACCESS_REQUEST_COLUMNS = `${ACCESS_REQUEST_BASE_COLUMNS}, team_note`;

function missingTeamNote(message: string | undefined): boolean {
  return !!message && message.includes("team_note");
}

export async function listAccessRequests(): Promise<AccessRequestRow[]> {
  const list = (columns: string) =>
    supabase.from("access_requests").select(columns).order("created_at", { ascending: false }).limit(200);
  let { data, error } = await list(ACCESS_REQUEST_COLUMNS);
  if (error && missingTeamNote(error.message)) ({ data, error } = await list(ACCESS_REQUEST_BASE_COLUMNS));
  if (error) throw new Error(`Failed to list access requests: ${error.message}`);
  return (data ?? []) as unknown as AccessRequestRow[];
}

export async function getAccessRequest(id: number): Promise<AccessRequestRow | null> {
  const one = (columns: string) => supabase.from("access_requests").select(columns).eq("id", id).maybeSingle();
  let { data, error } = await one(ACCESS_REQUEST_COLUMNS);
  if (error && missingTeamNote(error.message)) ({ data, error } = await one(ACCESS_REQUEST_BASE_COLUMNS));
  if (error) throw new Error(`Failed to read access request ${id}: ${error.message}`);
  return (data as unknown as AccessRequestRow | null) ?? null;
}

/** Requests still waiting for the team, for the count beside Clients in the menu. */
export async function countWaitingAccessRequests(): Promise<number> {
  const { count, error } = await supabase
    .from("access_requests")
    .select("id", { count: "exact", head: true })
    .in("status", ["new", "approved"]);
  if (error) throw new Error(`Failed to count access requests: ${error.message}`);
  return count ?? 0;
}

export async function updateAccessRequest(
  id: number,
  patch: Partial<Pick<AccessRequestRow, "status" | "category" | "invited_at" | "team_note">>
): Promise<void> {
  const { error } = await supabase.from("access_requests").update(patch).eq("id", id);
  if (error) {
    throw new Error(
      "team_note" in patch && missingTeamNote(error.message)
        ? "Team notes need the latest database migration to be applied."
        : `Failed to update access request ${id}: ${error.message}`
    );
  }
}

// IMP-02: withdraw or delete drafts and route attempts. The rules are in lib/fixCleanup.ts.

export async function deleteFixDraft(category: string, id: number): Promise<void> {
  const { error } = await supabase.from("fix_drafts").delete().eq("id", id).eq("category", category);
  if (error) throw new Error(`Failed to delete the draft: ${error.message}`);
}

export async function getRouteAttempt(category: string, id: number): Promise<FixRouteAttempt | null> {
  const { data, error } = await supabase.from("fix_route_attempts").select("*").eq("id", id).eq("category", category).maybeSingle();
  if (error) throw new Error(`Failed to load the route attempt: ${error.message}`);
  return (data as FixRouteAttempt | null) ?? null;
}

export async function withdrawRouteAttempt(category: string, id: number): Promise<void> {
  const { error } = await supabase
    .from("fix_route_attempts")
    .update({ status: "abandoned", ended_at: new Date().toISOString() })
    .eq("id", id)
    .eq("category", category);
  if (error) throw new Error(`Failed to withdraw the route attempt: ${error.message}`);
}

export async function deleteRouteAttempt(category: string, id: number): Promise<void> {
  const { error } = await supabase.from("fix_route_attempts").delete().eq("id", id).eq("category", category);
  if (error) throw new Error(`Failed to delete the route attempt: ${error.message}`);
}
