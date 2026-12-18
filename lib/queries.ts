// Query helpers that go beyond what's precomputed in metrics_cache
// (lib/metrics.ts) - session lists/detail, entity drill-downs, fixes, and
// filtered page/source joins. Reads live from Supabase (see lib/metrics.ts
// for why: no local-filesystem/native-module dependency at runtime, so the
// app can run on Cloudflare Workers). Supabase/PostgREST doesn't do the
// multi-table joins the old raw SQL did, so each function fetches the
// relevant tables and joins/aggregates them in memory instead - the same
// shape of work, just client-side.

import { supabase, fetchAllRows, fetchAllRowsIn } from "./supabase";
import { checkRetest } from "./retestSafeguards";
import { findDomainMatch, roleToTag, resolveSourceTag, isPlaceholderDomain } from "./domains";
import { fixPlacement, type FixPlacement } from "./fixPlacement";
import type { FixEvidence, FixConfidence } from "./fixEvidence";
import { deriveFixId } from "./fixId";
import { getAgentTier, type AgentTier } from "./agents";
import { builtItself } from "./builtItself";
import { isSandboxSession, SANDBOX_RUNNER } from "./measuredInstalls";
import { getOverviewPageMetrics, getRegistryCoverage } from "./metrics";
import { computePlatformActions, type Owner, type PlatformAction } from "./platformActions";
import { TAG_LABELS } from "@/components/TagChip";

/** Answer session ids of a category belonging to one agent group (coding
 *  agents / AI models). Sandbox builds are left out (J-10). */
async function sessionIdsInGroup(category: string, group: AgentTier): Promise<Set<string>> {
  const rows = await fetchAllRows<{ session_id: string; agent: string }>((from, to) =>
    supabase.from("sessions").select("session_id, agent").eq("category", category).neq("runner", SANDBOX_RUNNER).range(from, to)
  );
  return new Set(rows.filter((r) => getAgentTier(r.agent) === group).map((r) => r.session_id));
}

// ---------------------------------------------------------------------------
// categories / entities / verticals / questions
// ---------------------------------------------------------------------------

export interface CategoryRow {
  slug: string;
  brand: string;
  brand_domain: string;
}

export async function getMetricsComputedAt(category: string, key: string = "overview"): Promise<string | null> {
  const { data, error } = await supabase
    .from("metrics_cache")
    .select("computed_at")
    .eq("category", category)
    .eq("key", key)
    .maybeSingle();
  if (error) throw new Error(`Failed to read computed_at for ${category}: ${error.message}`);
  return (data?.computed_at as string) ?? null;
}

export async function getCategory(category: string): Promise<CategoryRow | null> {
  const { data, error } = await supabase
    .from("categories")
    .select("slug, brand, brand_domain")
    .eq("slug", category)
    .maybeSingle();
  if (error) throw new Error(`Failed to load category ${category}: ${error.message}`);
  return data ?? null;
}

export interface EntityRow {
  id: string;
  category: string;
  name: string;
  role: string;
  domains: string[];
  aliases: string[];
}

export async function getEntities(category: string): Promise<EntityRow[]> {
  const rows = await fetchAllRows<{
    id: string;
    category: string;
    name: string;
    role: string;
    domains_json: string;
    aliases_json: string;
  }>((from, to) =>
    supabase
      .from("entities")
      .select("id, category, name, role, domains_json, aliases_json")
      .eq("category", category)
      .order("name", { ascending: true })
      .range(from, to)
  );
  return rows.map((r) => ({
    id: r.id,
    category: r.category,
    name: r.name,
    role: r.role,
    domains: JSON.parse(r.domains_json),
    aliases: JSON.parse(r.aliases_json),
  }));
}

export async function getEntity(category: string, entityId: string): Promise<EntityRow | null> {
  const entities = await getEntities(category);
  return entities.find((e) => e.id === entityId) ?? null;
}

export async function getBrandEntityId(category: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("entities")
    .select("id")
    .eq("category", category)
    .eq("role", "brand")
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Failed to load brand entity for ${category}: ${error.message}`);
  return data?.id ?? null;
}

/** The category's do-it-yourself options (entities with role "diy"), for "built it itself" (J-13). */
export async function getDiyEntityIds(category: string): Promise<Set<string>> {
  const { data, error } = await supabase.from("entities").select("id").eq("category", category).eq("role", "diy");
  if (error) throw new Error(`Failed to load do-it-yourself entities for ${category}: ${error.message}`);
  return new Set((data ?? []).map((e: { id: string }) => e.id));
}

export interface VerticalRow {
  slug: string;
  name: string;
  audience: string | null;
  headline_question: string | null;
}

export async function getVerticals(category: string): Promise<VerticalRow[]> {
  const { data, error } = await supabase
    .from("verticals")
    .select("slug, name, audience, headline_question")
    .eq("category", category)
    .order("name", { ascending: true });
  if (error) throw new Error(`Failed to load verticals for ${category}: ${error.message}`);
  return data ?? [];
}

export interface QuestionRow {
  id: string;
  vertical: string;
  intent: string | null;
  phrasing_a: string | null;
  phrasing_b: string | null;
  phrasing_c: string | null;
}

export async function getQuestions(category: string, vertical?: string): Promise<QuestionRow[]> {
  let q = supabase
    .from("questions")
    .select("id, vertical, intent, phrasing_a, phrasing_b, phrasing_c")
    .eq("category", category);
  if (vertical) q = q.eq("vertical", vertical);
  const { data, error } = await q.order("vertical", { ascending: true }).order("id", { ascending: true });
  if (error) throw new Error(`Failed to load questions for ${category}: ${error.message}`);
  return data ?? [];
}

// ---------------------------------------------------------------------------
// domain tags
// ---------------------------------------------------------------------------

export interface DomainTagRow {
  domain: string;
  tag: string;
  label: string | null;
  entity_id: string | null;
}

export async function getDomainTags(category: string): Promise<Map<string, DomainTagRow>> {
  const rows = await fetchAllRows<DomainTagRow>((from, to) =>
    supabase
      .from("domain_tags")
      .select("domain, tag, label, entity_id")
      .eq("category", category)
      .range(from, to)
  );
  return new Map(rows.map((r) => [r.domain, r]));
}

/**
 * Resolves a source domain to a tag using the same precedence as
 * scripts/aggregate.ts: entity match (subdomain-aware; brand -> "yours",
 * competitor -> "rival", diy -> "diy") beats domain_hints (also
 * subdomain-aware) beats the built-in source type from lib/domains.ts.
 */
export async function buildDomainTagResolver(category: string, entitiesPromise = getEntities(category)): Promise<(domain: string | null) => string> {
  const [domainTags, entities] = await Promise.all([getDomainTags(category), entitiesPromise]);
  const entityByDomain = new Map<string, EntityRow>();
  for (const e of entities) {
    for (const d of e.domains) {
      entityByDomain.set(d.replace(/^www\./i, "").toLowerCase(), e);
    }
  }
  return (domain: string | null) => {
    if (!domain) return resolveSourceTag(null, null, domain);
    const matchedEntity = findDomainMatch(domain, entityByDomain);
    const tagRow = findDomainMatch(domain, domainTags);
    return resolveSourceTag(matchedEntity?.role, tagRow?.tag, domain);
  };
}

// ---------------------------------------------------------------------------
// sessions list + detail
// ---------------------------------------------------------------------------

export interface SessionListRow {
  session_id: string;
  vertical: string;
  question_id: string;
  phrasing_id: string;
  prompt: string;
  agent: string;
  /** The model behind the agent; null when not recorded. */
  model: string | null;
  runner: string;
  asked_at: string;
  winner: string | null;
  /** The tracked product the winner matched, when it matched one. */
  winner_entity_id: string | null;
  /** The agent chose the brand as the product to install. */
  brand_installed: boolean;
  /** J-13: the agent built it itself instead of installing a product (lib/builtItself.ts). */
  built_itself: boolean;
  brand_position: number | null;
  n_sources: number;
}

// ---------------------------------------------------------------------------
// Context Manager (RAG chatbox) - grounding data for the chat feature
// ---------------------------------------------------------------------------

export interface ContextSession {
  session_id: string;
  agent: string;
  prompt: string;
  answer_summary: string | null;
  vendors: { name: string; position: number; framing: string }[];
}

/** All sessions for a category, with their answer summary and ranked vendor
 *  mentions, for the Context Manager chatbox to search over and cite. */
export async function getSessionsForContext(category: string): Promise<ContextSession[]> {
  const { data: sessionRows, error } = await supabase
    .from("sessions")
    .select("session_id, agent, prompt, answer_summary")
    .eq("category", category);
  if (error) throw new Error(`Failed to load sessions for ${category}: ${error.message}`);
  const sessions = sessionRows ?? [];
  if (sessions.length === 0) return [];

  const sessionIds = sessions.map((s) => s.session_id);
  const mentions = await fetchAllRowsIn<{ session_id: string; raw_name: string; position: number; framing: string }>(
    sessionIds, (ids, from, to) =>
      supabase
        .from("mentions")
        .select("session_id, raw_name, position, framing")
        .in("session_id", ids)
        .order("position", { ascending: true })
        .range(from, to)
  );

  const mentionsBySession = new Map<string, { name: string; position: number; framing: string }[]>();
  for (const m of mentions) {
    if (!mentionsBySession.has(m.session_id)) mentionsBySession.set(m.session_id, []);
    mentionsBySession.get(m.session_id)!.push({ name: m.raw_name, position: m.position, framing: m.framing });
  }

  return sessions.map((s) => ({
    session_id: s.session_id,
    agent: s.agent,
    prompt: s.prompt,
    answer_summary: s.answer_summary,
    vendors: mentionsBySession.get(s.session_id) ?? [],
  }));
}

/** Distinct source domains read across a set of sessions - backs the
 *  Context Manager harness's "Documents" section, which only shows domains
 *  that have actually been surfaced by a past chat answer. */
export async function getSourceDomainsForSessions(
  sessionIds: string[]
): Promise<{ domain: string; url: string; session_id: string }[]> {
  if (sessionIds.length === 0) return [];
  const rows = await fetchAllRowsIn<{ domain: string; url: string; session_id: string }>(sessionIds, (ids, from, to) =>
    supabase
      .from("sources")
      .select("domain, url, session_id")
      .in("session_id", ids)
      .not("domain", "is", null)
      .order("session_id", { ascending: true })
      .range(from, to)
  );

  const seen = new Set<string>();
  const out: { domain: string; url: string; session_id: string }[] = [];
  for (const r of rows) {
    if (seen.has(r.domain)) continue;
    seen.add(r.domain);
    out.push(r);
  }
  return out;
}

interface RawSessionRow {
  session_id: string;
  vertical: string;
  question_id: string;
  phrasing_id: string;
  prompt: string;
  agent: string;
  model: string | null;
  runner: string;
  asked_at: string;
}
interface RawMentionRow {
  session_id: string;
  entity_id: string | null;
  raw_name: string;
  position: number;
  framing: string;
}

/** For the full list, the category is known up front. Fetch the two
 * supporting tables alongside sessions instead of waiting for their IDs.
 * Filtered views still fetch just their selected IDs. */
async function categorySessionEvidence(category: string) {
  return Promise.all([
    fetchAllRows<RawMentionRow>((from, to) =>
      supabase.from("mentions").select("session_id, entity_id, raw_name, position, framing").eq("category", category).range(from, to)
    ),
    fetchAllRows<{ session_id: string }>((from, to) =>
      supabase.from("sources").select("session_id").eq("category", category).range(from, to)
    ),
  ]);
}

export async function getSessionsList(
  category: string,
  vertical?: string,
  fromDate?: string,
  toDate?: string,
  group?: AgentTier
): Promise<SessionListRow[]> {
  let q = supabase
    .from("sessions")
    .select("session_id, vertical, question_id, phrasing_id, prompt, agent, model, runner, asked_at")
    .eq("category", category);
  if (vertical) q = q.eq("vertical", vertical);
  if (fromDate) {
    // Normalize the same way toDate is below (datetime-local inputs arrive
    // as e.g. "2026-10-25T00:00" - no seconds/ms/timezone - which Postgres
    // can parse inconsistently); always compare against a full ISO string.
    let adjustedFromDate = fromDate;
    if (adjustedFromDate.includes("T") && !adjustedFromDate.includes("Z")) {
      const dateOnly = adjustedFromDate.split("T")[0];
      adjustedFromDate = dateOnly + "T00:00:00.000Z";
    } else if (!adjustedFromDate.includes("T")) {
      adjustedFromDate = adjustedFromDate + "T00:00:00.000Z";
    }
    q = q.gte("asked_at", adjustedFromDate);
  }
  if (toDate) {
    // Ensure toDate includes the entire day by setting time to 23:59:59.999Z
    let adjustedToDate = toDate;
    if (adjustedToDate.includes("T") && !adjustedToDate.includes("Z")) {
      // Format: "2026-09-09T00:00" -> "2026-09-09T23:59:59.999Z"
      const dateOnly = adjustedToDate.split("T")[0];
      adjustedToDate = dateOnly + "T23:59:59.999Z";
    } else if (!adjustedToDate.includes("T")) {
      // Format: "2026-09-09" -> "2026-09-09T23:59:59.999Z"
      adjustedToDate = adjustedToDate + "T23:59:59.999Z";
    }
    q = q.lte("asked_at", adjustedToDate);
  }

  // Fetch both roles with the session rows, preserving the role-specific helpers elsewhere.
  const [{ data: roles, error: roleError }, { data: sessionRows, error }, evidence] = await Promise.all([
    supabase.from("entities").select("id, role").eq("category", category).in("role", ["brand", "diy"]),
    q.order("asked_at", { ascending: false })
      .order("question_id", { ascending: true })
      .order("phrasing_id", { ascending: true }),
    !vertical && !fromDate && !toDate ? categorySessionEvidence(category) : null,
  ]);
  if (error) throw new Error(`Failed to load sessions for ${category}: ${error.message}`);
  if (roleError) throw new Error(`Failed to load session entity roles for ${category}: ${roleError.message}`);
  const entities = (roles ?? []) as { id: string; role: string }[];
  const brandEntityId = entities.find((row) => row.role === "brand")?.id ?? null;
  const diyEntityIds = new Set(entities.filter((row) => row.role === "diy").map((row) => row.id));
  const sessions = ((sessionRows ?? []) as RawSessionRow[]).filter((s) => !group || getAgentTier(s.agent) === group);

  if (sessions.length === 0) return [];
  const sessionIds = sessions.map((s) => s.session_id);

  const [mentions, sourceRows] = evidence ?? await Promise.all([
    fetchAllRowsIn<RawMentionRow>(sessionIds, (ids, from, to) =>
      supabase
        .from("mentions")
        .select("session_id, entity_id, raw_name, position, framing")
        .in("session_id", ids)
        .range(from, to)
    ),
    fetchAllRowsIn<{ session_id: string }>(sessionIds, (ids, from, to) =>
      supabase.from("sources").select("session_id").in("session_id", ids).range(from, to)
    ),
  ]);
  const mentionsBySession = new Map<string, RawMentionRow[]>();
  for (const m of mentions) {
    if (!mentionsBySession.has(m.session_id)) mentionsBySession.set(m.session_id, []);
    mentionsBySession.get(m.session_id)!.push(m);
  }

  const sourceCountMap = new Map<string, number>();
  for (const r of sourceRows) {
    sourceCountMap.set(r.session_id, (sourceCountMap.get(r.session_id) ?? 0) + 1);
  }

  return sessions.map((s) => {
    const ms = mentionsBySession.get(s.session_id) ?? [];
    const winnerMention = ms.find((m) => m.position === 1 && m.framing === "recommended");
    const brandMention = brandEntityId ? ms.find((m) => m.entity_id === brandEntityId) : undefined;
    return {
      session_id: s.session_id,
      vertical: s.vertical,
      question_id: s.question_id,
      phrasing_id: s.phrasing_id,
      prompt: s.prompt,
      agent: s.agent,
      model: s.model ?? null,
      runner: s.runner,
      asked_at: s.asked_at,
      winner: winnerMention ? winnerMention.raw_name : null,
      winner_entity_id: winnerMention?.entity_id ?? null,
      brand_installed: !!brandEntityId && winnerMention?.entity_id === brandEntityId,
      built_itself: builtItself(winnerMention ? { name: winnerMention.raw_name, entity_id: winnerMention.entity_id } : null, diyEntityIds),
      brand_position: brandMention ? brandMention.position : null,
      n_sources: sourceCountMap.get(s.session_id) ?? 0,
    };
  });
}

export interface SessionDetail {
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
  mentions: {
    entity_id: string | null;
    raw_name: string;
    position: number;
    framing: string;
    reason: string | null;
    install_snippet: string | null;
    is_brand: boolean;
  }[];
  sources: {
    seq: number;
    kind: string;
    url: string;
    domain: string | null;
    path: string | null;
    query: string | null;
    title: string | null;
    used_for: string | null;
    cited_in_answer: boolean;
    tag: string | null;
  }[];
  question_intent: string | null;
  siblings: { session_id: string; phrasing_id: string; agent: string }[];
}

export async function getSessionDetail(sessionId: string): Promise<SessionDetail | null> {
  const { data: sessionRows, error: sessionErr } = await supabase
    .from("sessions")
    .select(
      "session_id, category, vertical, question_id, phrasing_id, agent, model, prompt, asked_at, answer_summary, plan_text, runner"
    )
    .eq("session_id", sessionId)
    .limit(1);
  if (sessionErr) throw new Error(`Failed to load session ${sessionId}: ${sessionErr.message}`);
  const session = sessionRows?.[0] as
    | {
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
      }
    | undefined;
  if (!session) return null;

  const [brandEntityId, resolveTag, mentionRows, sourceRows, questionRows, siblingRows] = await Promise.all([
    getBrandEntityId(session.category),
    buildDomainTagResolver(session.category),
    fetchAllRows<{
      entity_id: string | null;
      raw_name: string;
      position: number;
      framing: string;
      reason: string | null;
      install_snippet: string | null;
    }>((from, to) =>
      supabase
        .from("mentions")
        .select("entity_id, raw_name, position, framing, reason, install_snippet")
        .eq("session_id", sessionId)
        .order("position", { ascending: true })
        .range(from, to)
    ),
    fetchAllRows<{
      seq: number;
      kind: string;
      url: string;
      domain: string | null;
      path: string | null;
      query: string | null;
      title: string | null;
      used_for: string | null;
      cited_in_answer: boolean;
    }>((from, to) =>
      supabase
        .from("sources")
        .select("seq, kind, url, domain, path, query, title, used_for, cited_in_answer")
        .eq("session_id", sessionId)
        .order("seq", { ascending: true })
        .range(from, to)
    ),
    supabase.from("questions").select("intent").eq("category", session.category).eq("id", session.question_id).limit(1),
    // Other recorded runs of this exact buyer question - different phrasing
    // and/or agent - so the session page can explain how this test differs
    // from its siblings instead of leaving "phrasing B" unexplained.
    supabase
      .from("sessions")
      .select("session_id, phrasing_id, agent")
      .eq("category", session.category)
      .eq("question_id", session.question_id)
      .neq("session_id", sessionId)
      .order("phrasing_id", { ascending: true }),
  ]);

  const question = questionRows.data?.[0] as { intent: string | null } | undefined;

  return {
    ...session,
    mentions: mentionRows.map((m) => ({
      ...m,
      is_brand: !!brandEntityId && m.entity_id === brandEntityId,
    })),
    sources: sourceRows.map((s) => ({
      ...s,
      cited_in_answer: !!s.cited_in_answer,
      tag: s.domain ? resolveTag(s.domain) : null,
    })),
    question_intent: question?.intent ?? null,
    siblings: (siblingRows.data ?? []) as { session_id: string; phrasing_id: string; agent: string }[],
  };
}

// ---------------------------------------------------------------------------
// entity (competitor) drill-down
// ---------------------------------------------------------------------------

export interface EntityWinRow {
  session_id: string;
  question_id: string;
  vertical: string;
  intent: string | null;
  phrasing_id: string;
}

export interface EntityDomainRow {
  domain: string;
  n_sessions: number;
  tag: string;
}

export async function getEntityWins(category: string, entityId: string, group?: AgentTier): Promise<EntityWinRow[]> {
  const winMentions = await fetchAllRows<{ session_id: string }>((from, to) =>
    supabase
      .from("mentions")
      .select("session_id")
      .eq("entity_id", entityId)
      .eq("position", 1)
      .eq("framing", "recommended")
      .range(from, to)
  );
  if (winMentions.length === 0) return [];
  const candidateSessionIds = [...new Set(winMentions.map((m) => m.session_id))];
  const inGroup = group ? await sessionIdsInGroup(category, group) : null;

  const sessions = await fetchAllRows<{
    session_id: string;
    question_id: string;
    vertical: string;
    phrasing_id: string;
  }>((from, to) =>
    supabase
      .from("sessions")
      .select("session_id, question_id, vertical, phrasing_id")
      .eq("category", category)
      .in("session_id", candidateSessionIds)
      .range(from, to)
  );
  if (sessions.length === 0) return [];

  const questionIds = [...new Set(sessions.map((s) => s.question_id))];
  const questions = await fetchAllRows<{ id: string; intent: string | null }>((from, to) =>
    supabase
      .from("questions")
      .select("id, intent")
      .eq("category", category)
      .in("id", questionIds)
      .range(from, to)
  );
  const intentById = new Map(questions.map((q) => [q.id, q.intent]));

  return sessions
    .filter((s) => !inGroup || inGroup.has(s.session_id))
    .map((s) => ({
      session_id: s.session_id,
      question_id: s.question_id,
      vertical: s.vertical,
      intent: intentById.get(s.question_id) ?? null,
      phrasing_id: s.phrasing_id,
    }))
    .sort((a, b) => a.question_id.localeCompare(b.question_id) || a.phrasing_id.localeCompare(b.phrasing_id));
}

export async function getEntityWinDomains(category: string, entityId: string, group?: AgentTier): Promise<EntityDomainRow[]> {
  const wins = await getEntityWins(category, entityId, group);
  if (wins.length === 0) return [];
  const sessionIds = wins.map((w) => w.session_id);
  const resolveTag = await buildDomainTagResolver(category);

  const rows = await fetchAllRowsIn<{ domain: string; session_id: string }>(sessionIds, (ids, from, to) =>
    supabase
      .from("sources")
      .select("domain, session_id")
      .in("session_id", ids)
      .eq("kind", "fetch")
      .not("domain", "is", null)
      .range(from, to)
  );

  const byDomain = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!byDomain.has(r.domain)) byDomain.set(r.domain, new Set());
    byDomain.get(r.domain)!.add(r.session_id);
  }

  return [...byDomain.entries()]
    .map(([domain, sids]) => ({
      domain,
      n_sessions: sids.size,
      tag: resolveTag(domain),
    }))
    .sort((a, b) => b.n_sessions - a.n_sessions)
    .slice(0, 20);
}

/** What the brand actually achieved in the study, as three separate outcomes.
 *  - installed: the brand was position 1 and framed as the recommendation, the
 *    product the agent's plan chooses to install.
 *  - installedWithCommand: installed sessions whose answer also includes a
 *    concrete install snippet for the brand.
 * Answer sessions only: what sandbox builds actually installed is the
 * overview's measured_installs (J-10). */
export interface BrandOutcomeMetrics {
  sessions: number;
  installed: number;
  installedWithCommand: number;
}

/** Look up the selected study once per request. Both evidence tables are
 * indexed by session_id. Filter by category as well, since a session ID
 * only has to be unique within its category. No user data is cached. */
export function startOverviewStudy(category: string, group: AgentTier, summary?: ReturnType<typeof getOverviewPageMetrics>) {
  const sessions = fetchAllRows<{
    session_id: string; agent: string; question_id: string; phrasing_id: string; vertical: string; runner: string;
  }>((from, to) =>
    supabase.from("sessions").select("session_id, agent, question_id, phrasing_id, vertical, runner")
      .eq("category", category).range(from, to)
  ).then(rows => rows.filter(s => s.runner != null && !isSandboxSession(s) && getAgentTier(s.agent) === group));
  const ids = sessions.then(rows => rows.map(s => s.session_id));
  let metrics = summary;
  const entities = getEntities(category);
  return {
    category,
    group,
    // The site recommendations and headline use the same metrics batch.
    get metrics() { return metrics ??= getOverviewPageMetrics(category, group); },
    sessions,
    entities,
    questions: getQuestions(category),
    resolveTag: buildDomainTagResolver(category, entities),
    mentions: ids.then(sessionIds => fetchAllRowsIn<RawMentionRow & { install_snippet: string | null }>(
      sessionIds, (batch, from, to) =>
        supabase.from("mentions").select("session_id, entity_id, raw_name, position, framing, install_snippet")
          .eq("category", category).in("session_id", batch).range(from, to)
    )),
    reads: ids.then(sessionIds => fetchAllRowsIn<{ url: string; domain: string | null; session_id: string }>(
      sessionIds, (batch, from, to) =>
        supabase.from("sources").select("url, domain, session_id")
          .eq("category", category).in("session_id", batch).eq("kind", "fetch").range(from, to)
    )),
  };
}
export type OverviewStudy = ReturnType<typeof startOverviewStudy>;

export async function getBrandOutcomeMetrics(category: string, group?: AgentTier, study?: OverviewStudy): Promise<BrandOutcomeMetrics | null> {
  if (study && study.category !== category) throw new Error("Study category mismatch");
  if (study && study.group !== group) throw new Error("Study group mismatch");
  const [brandId, allSessions] = await Promise.all([
    study ? study.entities.then((rows) => rows.find((e) => e.role === "brand")?.id) : getBrandEntityId(category),
    study?.sessions ?? fetchAllRows<{ session_id: string; agent: string; runner: string }>((from, to) =>
      supabase.from("sessions").select("session_id, agent, runner").eq("category", category).range(from, to)
    ),
  ]);
  if (!brandId) return null;
  const sessions = allSessions.filter((s) => (!group || getAgentTier(s.agent) === group) && !isSandboxSession(s));
  if (sessions.length === 0) return null;
  const ids = new Set(sessions.map((s) => s.session_id));
  const mentions = study
    ? (await study.mentions).filter(m => m.entity_id === brandId)
    : await fetchAllRows<{ session_id: string; position: number; framing: string; install_snippet: string | null }>(
        (from, to) =>
          supabase.from("mentions").select("session_id, position, framing, install_snippet")
            .eq("entity_id", brandId).range(from, to)
      );
  const first = new Set<string>();
  const ready = new Set<string>();
  for (const m of mentions) {
    if (!ids.has(m.session_id)) continue;
    if (m.position === 1 && m.framing === "recommended") first.add(m.session_id);
    if (m.install_snippet && m.install_snippet.trim()) ready.add(m.session_id);
  }
  const installedWithCommand = [...first].filter((id) => ready.has(id)).length;
  return { sessions: ids.size, installed: first.size, installedWithCommand };
}

export async function getEntityInstallSnippets(category: string, entityId: string, group?: AgentTier): Promise<string[]> {
  const mentions = await fetchAllRows<{ session_id: string; install_snippet: string }>((from, to) =>
    supabase
      .from("mentions")
      .select("session_id, install_snippet")
      .eq("entity_id", entityId)
      .not("install_snippet", "is", null)
      .neq("install_snippet", "")
      .range(from, to)
  );
  if (mentions.length === 0) return [];

  const sessionIds = [...new Set(mentions.map((m) => m.session_id))];
  const sessions = await fetchAllRowsIn<{ session_id: string; agent: string }>(sessionIds, (ids, from, to) =>
    supabase.from("sessions").select("session_id, agent").eq("category", category).in("session_id", ids).range(from, to)
  );
  const validSessionIds = new Set(sessions.filter((s) => !group || getAgentTier(s.agent) === group).map((s) => s.session_id));

  return [...new Set(mentions.filter((m) => validSessionIds.has(m.session_id)).map((m) => m.install_snippet))];
}

export interface EntityInstallReasonRow {
  session_id: string;
  reason: string;
  sources: { domain: string | null; url: string; title: string | null }[];
}

/** The "why" behind each install - client feedback: "The competitor view
 *  shows who wins, but not why the agent installed that product." One row
 *  per session where this entity was actually installed (position 1,
 *  framing "recommended"), with the agent's stated reason and the top
 *  pages it read in that same session (docs/GitHub/Medium, etc). */
export async function getEntityInstallReasons(category: string, entityId: string, group?: AgentTier): Promise<EntityInstallReasonRow[]> {
  const inGroup = group ? await sessionIdsInGroup(category, group) : null;
  const mentions = (
    await fetchAllRows<{ session_id: string; reason: string | null }>((from, to) =>
      supabase
        .from("mentions")
        .select("session_id, reason")
        .eq("category", category)
        .eq("entity_id", entityId)
        .eq("position", 1)
        .eq("framing", "recommended")
        .not("reason", "is", null)
        .neq("reason", "")
        .range(from, to)
    )
  ).filter((m) => !inGroup || inGroup.has(m.session_id));
  if (mentions.length === 0) return [];

  const sessionIds = [...new Set(mentions.map((m) => m.session_id))];
  const sourceRows = await fetchAllRowsIn<{
    session_id: string;
    domain: string | null;
    url: string;
    title: string | null;
    seq: number;
    cited_in_answer: boolean;
  }>(sessionIds, (ids, from, to) =>
    supabase
      .from("sources")
      .select("session_id, domain, url, title, seq, cited_in_answer")
      .in("session_id", ids)
      .eq("kind", "fetch")
      .range(from, to)
  );

  const sourcesBySession = new Map<string, typeof sourceRows>();
  for (const s of sourceRows) {
    if (!sourcesBySession.has(s.session_id)) sourcesBySession.set(s.session_id, []);
    sourcesBySession.get(s.session_id)!.push(s);
  }

  return mentions.map((m) => {
    const sessionSources = (sourcesBySession.get(m.session_id) ?? [])
      .sort((a, b) => (b.cited_in_answer === a.cited_in_answer ? a.seq - b.seq : b.cited_in_answer ? 1 : -1))
      .slice(0, 3)
      .map((s) => ({ domain: s.domain, url: s.url, title: s.title }));
    return { session_id: m.session_id, reason: m.reason as string, sources: sessionSources };
  });
}

// ---------------------------------------------------------------------------
// fixes
// ---------------------------------------------------------------------------

export interface FixRow {
  id: number;
  rank: number;
  title: string;
  action: string;
  why: string | null;
  model_urls: { url: string; note?: string }[];
  uplift_estimate: string | null;
  surface_tag: string | null;
  placement: FixPlacement | null;
  status: "open" | "in_progress" | "done" | "ignored";
  status_changed_at: string | null;
  issue_url: string | null;
  in_progress_note: string | null;
  done_note: string | null;
  execution_route: "agent" | "own_llm" | "activation" | null;
  change_state: "none" | "handoff_sent" | "draft_returned" | "implemented";
  draft_returned_at: string | null;
  implemented_at: string | null;
  owner_id: string | null;
  linked_session_ids: string[];
  linked_question_ids: string[];
  /** Stable across re-ingest, edits and new studies (lib/fixId.ts). */
  fix_id: string;
  /** What a retest found, kept apart from `status`: done does not mean improved. */
  measured_outcome: MeasuredOutcome;
  /** Only present when getFixes was called with { withEvidence: true }. */
  evidence: FixEvidence | null;
  confidence: FixConfidence | null;
}

export type MeasuredOutcome = "not_measured" | "pending" | "improved" | "no_change" | "regressed";

/** Overview only displays inline cards and counts by status. Avoid the
 * retest history and the detail page's optional linkage column fallbacks. */
export async function getOverviewFixes(category: string) {
  type Card = Pick<FixRow, "id" | "rank" | "title" | "action" | "why" | "surface_tag"> & { model_urls_json: string };
  const [cards, statuses] = await Promise.all([
    fetchAllRows<Card>((from, to) =>
      supabase.from("fixes").select("id, rank, title, action, why, model_urls_json, surface_tag")
        .eq("category", category).order("rank", { ascending: true }).range(from, to)
    ),
    fetchAllRows<{ fix_title: string; status: FixRow["status"] }>((from, to) =>
      supabase.from("fix_status").select("fix_title, status").eq("category", category).range(from, to)
    ).catch(() => []), // Older databases have no fix_status table.
  ]);
  const states = new Map(statuses.map(row => [row.fix_title, row.status]));
  return cards.map(({ model_urls_json, surface_tag, ...card }) => ({
    ...card,
    status: states.get(card.title) ?? "open",
    placement: fixPlacement(surface_tag),
    model_urls: JSON.parse(model_urls_json || "[]") as FixRow["model_urls"],
  }));
}

export async function getFixes(category: string, opts: { withEvidence?: boolean } = {}): Promise<FixRow[]> {
  type RawFixRow = {
    id: number;
    fix_id?: string | null;
    rank: number;
    title: string;
    action: string;
    why: string | null;
    model_urls_json: string;
    uplift_estimate: string | null;
    surface_tag: string | null;
    linked_session_ids_json: string | null;
    linked_question_ids_json: string | null;
  };

  // Newest column set first, falling back to what an un-migrated database has.
  const base = "id, rank, title, action, why, model_urls_json, uplift_estimate, surface_tag";
  const linkage = "linked_session_ids_json, linked_question_ids_json";
  const selects = [`${base}, fix_id, ${linkage}`, `${base}, ${linkage}`, base];
  async function loadRows() {
    let rows: RawFixRow[] | null = null;
    let lastError: unknown;
    for (const select of selects) {
      try {
        rows = (await fetchAllRows<RawFixRow>(
          (from, to) =>
            supabase.from("fixes").select(select).eq("category", category).order("rank", { ascending: true }).range(from, to) as unknown as PromiseLike<{
              data: RawFixRow[] | null;
              error: { message: string } | null;
            }>
        )).map((r) => ({
          ...r,
          linked_session_ids_json: r.linked_session_ids_json ?? null,
          linked_question_ids_json: r.linked_question_ids_json ?? null,
        }));
        break;
      } catch (err) {
        lastError = err;
      }
    }
    if (!rows) throw lastError;
    return rows;
  }

  async function loadStatuses() {
    let statuses: Record<
      string,
      {
        status: string;
        status_changed_at: string;
        issue_url: string | null;
        in_progress_note: string | null;
        done_note: string | null;
        execution_route: string | null;
        change_state: string;
        draft_returned_at: string | null;
        implemented_at: string | null;
        owner_id: string | null;
      }
    > = {};
    try {
      const { getFixStatuses } = await import("./supabase");
      statuses = await getFixStatuses(category);
    } catch {
      // fix_status table may not exist yet (migration not applied) - degrade
      // to "open" for everything rather than failing the whole page.
    }
    return statuses;
  }

  async function loadRetests() {
    // Latest retest per fix, so "done" is never read as "improved".
    const latestRetest = new Map<string, MeasuredOutcome>();
    try {
      const { data } = await supabase
        .from("fix_retests")
        .select("fix_title, result, retest_computed_at, created_at, change_live_at, baseline_computed_at, baseline_run_id, retest_run_id")
        .eq("category", category)
        .order("created_at", { ascending: false });
      for (const r of data ?? []) {
        if (latestRetest.has(r.fix_title as string)) continue;
        // A result that compared the data with itself (IMP-06) isn't a measurement yet.
        const compared = !!r.retest_computed_at && r.result !== "pending" && checkRetest(r as Parameters<typeof checkRetest>[0]).reportable;
        latestRetest.set(r.fix_title as string, compared ? (r.result as MeasuredOutcome) : "pending");
      }
    } catch {
      // fix_retests not migrated yet
    }
    return latestRetest;
  }

  const [rows, statuses, latestRetest] = await Promise.all([loadRows(), loadStatuses(), loadRetests()]);
  const mapped: FixRow[] = rows.map((r) => {
    const s = statuses[r.title];
    return {
      ...r,
      fix_id: r.fix_id || deriveFixId(category, r.title),
      measured_outcome: latestRetest.get(r.title) ?? "not_measured",
      model_urls: JSON.parse(r.model_urls_json || "[]"),
      placement: fixPlacement(r.surface_tag),
      status: (s?.status as FixRow["status"]) ?? "open",
      status_changed_at: s?.status_changed_at ?? null,
      issue_url: s?.issue_url ?? null,
      in_progress_note: s?.in_progress_note ?? null,
      done_note: s?.done_note ?? null,
      execution_route: (s?.execution_route as FixRow["execution_route"]) ?? null,
      change_state: (s?.change_state as FixRow["change_state"]) ?? "none",
      draft_returned_at: s?.draft_returned_at ?? null,
      implemented_at: s?.implemented_at ?? null,
      owner_id: s?.owner_id ?? null,
      linked_session_ids: JSON.parse(r.linked_session_ids_json || "[]"),
      linked_question_ids: JSON.parse(r.linked_question_ids_json || "[]"),
      evidence: null,
      confidence: null,
    };
  });

  if (opts.withEvidence) {
    try {
      const { computeFixEvidence } = await import("./fixEvidence");
      const byTitle = await computeFixEvidence(category, mapped);
      for (const fix of mapped) {
        fix.evidence = byTitle[fix.title]?.evidence ?? null;
        fix.confidence = byTitle[fix.title]?.confidence ?? null;
      }
    } catch {
      // Evidence is additive - the fix list must still load without it.
    }
  }
  return mapped;
}

/** Resolves a fix addressed by its stable id or by title to the title the
 *  per-fix tables are keyed by. An unknown id resolves to null. */
export async function resolveFixTitle(
  category: string,
  ref: { fixId?: unknown; fixTitle?: unknown }
): Promise<string | null> {
  const id = typeof ref.fixId === "string" ? ref.fixId.trim() : "";
  const title = typeof ref.fixTitle === "string" ? ref.fixTitle.trim() : "";
  if (!id) return title || null;
  const fixes = await getFixes(category);
  return fixes.find((f) => f.fix_id === id)?.title ?? null;
}

// ---------------------------------------------------------------------------
// pages, filtered by tag / vertical (joins sources -> sessions -> domain_tags,
// which metrics_cache's precomputed `pages` key doesn't do)
// ---------------------------------------------------------------------------

export interface FilteredPageRow {
  url: string;
  domain: string | null;
  tag: string;
  n_sessions: number;
  winners: { name: string; count: number; is_brand: boolean }[];
}

export async function getPagesFiltered(
  category: string,
  opts: { tag?: string; vertical?: string; group?: AgentTier } = {}
): Promise<FilteredPageRow[]> {
  const [brandEntityId, resolveTag] = await Promise.all([
    getBrandEntityId(category),
    buildDomainTagResolver(category),
  ]);

  let sessionsQuery = supabase.from("sessions").select("session_id, agent").eq("category", category).neq("runner", SANDBOX_RUNNER);
  if (opts.vertical) sessionsQuery = sessionsQuery.eq("vertical", opts.vertical);
  const categorySessions = (
    await fetchAllRows<{ session_id: string; agent: string }>((from, to) => sessionsQuery.range(from, to))
  ).filter((s) => !opts.group || getAgentTier(s.agent) === opts.group);
  const categorySessionIds = categorySessions.map((s) => s.session_id);
  if (categorySessionIds.length === 0) return [];

  const rows = await fetchAllRows<{ url: string; domain: string | null; session_id: string }>((from, to) =>
    supabase
      .from("sources")
      .select("url, domain, session_id")
      .in("session_id", categorySessionIds)
      .eq("kind", "fetch")
      .range(from, to)
  );

  const bySessionMentions = new Map<string, RawMentionRow[]>();
  const allSessionIds = [...new Set(rows.map((r) => r.session_id))];
  if (allSessionIds.length > 0) {
    const mentions = await fetchAllRows<RawMentionRow>((from, to) =>
      supabase
        .from("mentions")
        .select("session_id, entity_id, raw_name, position, framing")
        .in("session_id", allSessionIds)
        .range(from, to)
    );
    for (const m of mentions) {
      if (!bySessionMentions.has(m.session_id)) bySessionMentions.set(m.session_id, []);
      bySessionMentions.get(m.session_id)!.push(m);
    }
  }

  const byUrl = new Map<string, { domain: string | null; sessionIds: Set<string> }>();
  for (const r of rows) {
    if (!byUrl.has(r.url)) byUrl.set(r.url, { domain: r.domain, sessionIds: new Set() });
    byUrl.get(r.url)!.sessionIds.add(r.session_id);
  }

  let out = [...byUrl.entries()].map(([url, { domain, sessionIds }]) => {
    const winnerCounts = new Map<string, { count: number; is_brand: boolean }>();
    for (const sid of sessionIds) {
      const ms = bySessionMentions.get(sid) ?? [];
      const winner = ms.find((m) => m.position === 1 && m.framing === "recommended");
      const name = winner ? winner.raw_name : "(nothing installed)";
      const isBrand = !!winner && !!brandEntityId && winner.entity_id === brandEntityId;
      const prev = winnerCounts.get(name);
      winnerCounts.set(name, { count: (prev?.count ?? 0) + 1, is_brand: isBrand });
    }
    const tag = resolveTag(domain);
    return {
      url,
      domain,
      tag,
      n_sessions: sessionIds.size,
      winners: [...winnerCounts.entries()]
        .map(([name, v]) => ({ name, count: v.count, is_brand: v.is_brand }))
        .sort((a, b) => b.count - a.count),
    };
  });

  if (opts.tag) {
    out = out.filter((p) => p.tag === opts.tag);
  }

  out.sort((a, b) => b.n_sessions - a.n_sessions);
  return out.slice(0, 100);
}

// ---------------------------------------------------------------------------
// where to act first, per platform (JA-08): the fetched pages of each session,
// what it installed, and who owns each site or package (lib/platformActions.ts)
// ---------------------------------------------------------------------------

export async function getPlatformActions(category: string, group?: AgentTier, limit = 6, study?: OverviewStudy): Promise<PlatformAction[]> {
  if (study && study.category !== category) throw new Error("Study category mismatch");
  if (study && study.group !== group) throw new Error("Study group mismatch");
  const entitiesPromise = study?.entities ?? getEntities(category);
  const [entities, resolveTag, registries, rows] = await Promise.all([
    entitiesPromise,
    study?.resolveTag ?? buildDomainTagResolver(category, entitiesPromise),
    study ? study.metrics.then(m => m.registryCoverage) : getRegistryCoverage(category, group),
    study?.sessions ?? fetchAllRows<{ session_id: string; agent: string; vertical: string | null }>((from, to) =>
      supabase.from("sessions").select("session_id, agent, vertical").eq("category", category).neq("runner", SANDBOX_RUNNER).range(from, to)
    ),
  ]);
  const brand = entities.find((e) => e.role === "brand");
  const categorySessions = rows.filter((s) => !group || getAgentTier(s.agent) === group);
  const sessionIds = categorySessions.map((s) => s.session_id);
  if (sessionIds.length === 0) return [];
  const scenarioBySession = new Map(categorySessions.map((s) => [s.session_id, s.vertical]));

  // Preserve the existing session-batch order for recommendation ties.
  const [reads, mentions] = await Promise.all([
    study?.reads ?? fetchAllRowsIn<{ url: string; domain: string | null; session_id: string }>(sessionIds, (ids, from, to) =>
      supabase.from("sources").select("url, domain, session_id").in("session_id", ids).eq("kind", "fetch").range(from, to)
    ),
    study?.mentions ?? fetchAllRowsIn<RawMentionRow>(sessionIds, (ids, from, to) =>
      supabase.from("mentions").select("session_id, entity_id, raw_name, position, framing").in("session_id", ids).range(from, to)
    ),
  ]);

  // Installed = the answer's first pick, as on the Pages table and everywhere else in the app (CM-12).
  const installed = new Map<string, { entity_id: string | null; name: string } | null>();
  for (const m of mentions) {
    if (m.position === 1 && m.framing === "recommended") installed.set(m.session_id, { entity_id: m.entity_id, name: m.raw_name });
  }

  const entityByDomain = new Map<string, EntityRow>();
  for (const e of entities) for (const d of e.domains) entityByDomain.set(d.replace(/^www\./i, "").toLowerCase(), e);
  const entityById = new Map(entities.map((e) => [e.id, e]));

  // Package owners as aggregate.ts resolved them; GitHub repos fall back to their owner's other repos.
  const packageOwner = new Map<string, Owner>();
  for (const r of registries?.registries ?? []) {
    for (const p of r.packages) {
      const e = p.entity_id ? entityById.get(p.entity_id) : undefined;
      if (!e) continue;
      const owner = { id: e.id, name: e.name, role: e.role };
      packageOwner.set(`${r.registry}:${p.package.toLowerCase()}`, owner);
      if (r.registry === "github") packageOwner.set(`github:${p.package.toLowerCase().split("/")[0]}`, owner);
    }
  }

  return computePlatformActions(
    reads.filter((r) => !isPlaceholderDomain(r.domain)),
    {
      brand: { id: brand?.id ?? null, name: brand?.name ?? category },
      totalSessions: sessionIds.length,
      installed,
      ownerOfDomain: (domain) => {
        const e = findDomainMatch(domain, entityByDomain);
        return e ? { id: e.id, name: e.name, role: e.role } : null;
      },
      ownerOfPackage: (registry, pkg) => {
        const key = pkg.toLowerCase();
        return packageOwner.get(`${registry}:${key}`) ?? (registry === "github" ? packageOwner.get(`github:${key.split("/")[0]}`) ?? null : null);
      },
      otherGroup: (domain) => {
        const tag = resolveTag(domain);
        return { id: tag, name: TAG_LABELS[tag] ?? tag };
      },
      scenarioOf: (sessionId) => scenarioBySession.get(sessionId) ?? null,
    },
    limit
  );
}
