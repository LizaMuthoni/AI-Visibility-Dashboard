// Raw SQL query helpers over data/kordi.db that go beyond what's precomputed
// in metrics_cache (lib/metrics.ts) - session lists/detail, entity drill-downs,
// fixes, and filtered page/source joins. Kept separate from lib/metrics.ts so
// that file stays a pure typed reader over the metrics_cache JSON blobs.

import { db } from "./db";
import { findDomainMatch, roleToTag } from "./domains";

// ---------------------------------------------------------------------------
// categories / entities / verticals / questions
// ---------------------------------------------------------------------------

export interface CategoryRow {
  slug: string;
  brand: string;
  brand_domain: string;
}

export function getMetricsComputedAt(category: string, key: string = "overview"): string | null {
  const row = db
    .prepare(`SELECT computed_at FROM metrics_cache WHERE category = ? AND key = ?`)
    .get(category, key) as { computed_at: string } | undefined;
  return row?.computed_at ?? null;
}

export function getCategory(category: string): CategoryRow | null {
  return (
    (db
      .prepare(`SELECT slug, brand, brand_domain FROM categories WHERE slug = ?`)
      .get(category) as CategoryRow | undefined) ?? null
  );
}

export interface EntityRow {
  id: string;
  category: string;
  name: string;
  role: string;
  domains: string[];
  aliases: string[];
}

export function getEntities(category: string): EntityRow[] {
  const rows = db
    .prepare(`SELECT * FROM entities WHERE category = ? ORDER BY name`)
    .all(category) as {
    id: string;
    category: string;
    name: string;
    role: string;
    domains_json: string;
    aliases_json: string;
  }[];
  return rows.map((r) => ({
    id: r.id,
    category: r.category,
    name: r.name,
    role: r.role,
    domains: JSON.parse(r.domains_json),
    aliases: JSON.parse(r.aliases_json),
  }));
}

export function getEntity(category: string, entityId: string): EntityRow | null {
  return getEntities(category).find((e) => e.id === entityId) ?? null;
}

export function getBrandEntityId(category: string): string | null {
  const row = db
    .prepare(`SELECT id FROM entities WHERE category = ? AND role = 'brand' LIMIT 1`)
    .get(category) as { id: string } | undefined;
  return row?.id ?? null;
}

export interface VerticalRow {
  slug: string;
  name: string;
  audience: string | null;
  headline_question: string | null;
}

export function getVerticals(category: string): VerticalRow[] {
  return db
    .prepare(
      `SELECT slug, name, audience, headline_question FROM verticals WHERE category = ? ORDER BY name`
    )
    .all(category) as VerticalRow[];
}

export interface QuestionRow {
  id: string;
  vertical: string;
  intent: string | null;
  phrasing_a: string | null;
  phrasing_b: string | null;
  phrasing_c: string | null;
}

export function getQuestions(category: string, vertical?: string): QuestionRow[] {
  if (vertical) {
    return db
      .prepare(
        `SELECT id, vertical, intent, phrasing_a, phrasing_b, phrasing_c
         FROM questions WHERE category = ? AND vertical = ? ORDER BY id`
      )
      .all(category, vertical) as QuestionRow[];
  }
  return db
    .prepare(
      `SELECT id, vertical, intent, phrasing_a, phrasing_b, phrasing_c
       FROM questions WHERE category = ? ORDER BY vertical, id`
    )
    .all(category) as QuestionRow[];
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

export function getDomainTags(category: string): Map<string, DomainTagRow> {
  const rows = db
    .prepare(`SELECT domain, tag, label, entity_id FROM domain_tags WHERE category = ?`)
    .all(category) as DomainTagRow[];
  return new Map(rows.map((r) => [r.domain, r]));
}

/**
 * Resolves a source domain to a tag using the same precedence as
 * scripts/aggregate.ts: entity match (subdomain-aware; brand -> "yours",
 * competitor -> "rival", diy -> "diy") beats domain_hints (also
 * subdomain-aware) beats "unclassified".
 */
export function buildDomainTagResolver(category: string): (domain: string | null) => string {
  const domainTags = getDomainTags(category);
  const entityByDomain = new Map<string, EntityRow>();
  for (const e of getEntities(category)) {
    for (const d of e.domains) {
      entityByDomain.set(d.replace(/^www\./i, "").toLowerCase(), e);
    }
  }
  return (domain: string | null) => {
    if (!domain) return "unclassified";
    const matchedEntity = findDomainMatch(domain, entityByDomain);
    const tagRow = findDomainMatch(domain, domainTags);
    return roleToTag(matchedEntity?.role) ?? tagRow?.tag ?? "unclassified";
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
  runner: string;
  asked_at: string;
  winner: string | null;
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
export function getSessionsForContext(category: string): ContextSession[] {
  const sessions = db
    .prepare(`SELECT session_id, agent, prompt, answer_summary FROM sessions WHERE category = ?`)
    .all(category) as { session_id: string; agent: string; prompt: string; answer_summary: string | null }[];

  if (sessions.length === 0) return [];
  const sessionIds = sessions.map((s) => s.session_id);
  const placeholders = sessionIds.map(() => "?").join(",");
  const mentions = db
    .prepare(
      `SELECT session_id, raw_name, position, framing FROM mentions
       WHERE session_id IN (${placeholders}) ORDER BY position`
    )
    .all(...sessionIds) as { session_id: string; raw_name: string; position: number; framing: string }[];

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
export function getSourceDomainsForSessions(
  sessionIds: string[]
): { domain: string; url: string; session_id: string }[] {
  if (sessionIds.length === 0) return [];
  const placeholders = sessionIds.map(() => "?").join(",");
  const rows = db
    .prepare(
      `SELECT DISTINCT domain, url, session_id FROM sources
       WHERE session_id IN (${placeholders}) AND domain IS NOT NULL
       ORDER BY session_id`
    )
    .all(...sessionIds) as { domain: string; url: string; session_id: string }[];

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

export function getSessionsList(
  category: string,
  vertical?: string,
  fromDate?: string,
  toDate?: string
): SessionListRow[] {
  const brandEntityId = getBrandEntityId(category);

  // Build WHERE clause with date filtering
  let whereClause = "WHERE category = ?";
  const params: (string | undefined)[] = [category];

  if (vertical) {
    whereClause += " AND vertical = ?";
    params.push(vertical);
  }

  if (fromDate) {
    whereClause += " AND asked_at >= ?";
    params.push(fromDate);
  }

  if (toDate) {
    whereClause += " AND asked_at <= ?";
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
    params.push(adjustedToDate);
  }

  const query = `SELECT session_id, vertical, question_id, phrasing_id, prompt, agent, runner, asked_at
    FROM sessions
    ${whereClause}
    ORDER BY asked_at DESC, question_id, phrasing_id`;

  const sessions = db.prepare(query).all(...params) as RawSessionRow[];

  if (sessions.length === 0) return [];
  const sessionIds = sessions.map((s) => s.session_id);
  const placeholders = sessionIds.map(() => "?").join(",");

  const mentions = db
    .prepare(
      `SELECT session_id, entity_id, raw_name, position, framing FROM mentions
       WHERE session_id IN (${placeholders})`
    )
    .all(...sessionIds) as RawMentionRow[];
  const mentionsBySession = new Map<string, RawMentionRow[]>();
  for (const m of mentions) {
    if (!mentionsBySession.has(m.session_id)) mentionsBySession.set(m.session_id, []);
    mentionsBySession.get(m.session_id)!.push(m);
  }

  const sourceCounts = db
    .prepare(
      `SELECT session_id, COUNT(*) as n FROM sources WHERE session_id IN (${placeholders}) GROUP BY session_id`
    )
    .all(...sessionIds) as { session_id: string; n: number }[];
  const sourceCountMap = new Map(sourceCounts.map((r) => [r.session_id, r.n]));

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
      runner: s.runner,
      asked_at: s.asked_at,
      winner: winnerMention ? winnerMention.raw_name : null,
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
}

export function getSessionDetail(sessionId: string): SessionDetail | null {
  const session = db.prepare(`SELECT * FROM sessions WHERE session_id = ?`).get(sessionId) as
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

  const brandEntityId = getBrandEntityId(session.category);
  const resolveTag = buildDomainTagResolver(session.category);

  const mentionRows = db
    .prepare(
      `SELECT entity_id, raw_name, position, framing, reason, install_snippet
       FROM mentions WHERE session_id = ? ORDER BY position ASC`
    )
    .all(sessionId) as {
    entity_id: string | null;
    raw_name: string;
    position: number;
    framing: string;
    reason: string | null;
    install_snippet: string | null;
  }[];

  const sourceRows = db
    .prepare(
      `SELECT seq, kind, url, domain, path, query, title, used_for, cited_in_answer
       FROM sources WHERE session_id = ? ORDER BY seq ASC`
    )
    .all(sessionId) as {
    seq: number;
    kind: string;
    url: string;
    domain: string | null;
    path: string | null;
    query: string | null;
    title: string | null;
    used_for: string | null;
    cited_in_answer: number;
  }[];

  const question = db
    .prepare(`SELECT intent FROM questions WHERE id = ?`)
    .get(session.question_id) as { intent: string | null } | undefined;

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

export function getEntityWins(category: string, entityId: string): EntityWinRow[] {
  return db
    .prepare(
      `SELECT m.session_id as session_id, s.question_id as question_id, s.vertical as vertical,
              q.intent as intent, s.phrasing_id as phrasing_id
       FROM mentions m
       JOIN sessions s ON s.session_id = m.session_id
       LEFT JOIN questions q ON q.id = s.question_id
       WHERE s.category = ? AND m.entity_id = ? AND m.position = 1 AND m.framing = 'recommended'
       ORDER BY s.question_id, s.phrasing_id`
    )
    .all(category, entityId) as EntityWinRow[];
}

export function getEntityWinDomains(category: string, entityId: string): EntityDomainRow[] {
  const wins = getEntityWins(category, entityId);
  if (wins.length === 0) return [];
  const sessionIds = wins.map((w) => w.session_id);
  const placeholders = sessionIds.map(() => "?").join(",");
  const resolveTag = buildDomainTagResolver(category);

  const rows = db
    .prepare(
      `SELECT domain, session_id FROM sources
       WHERE session_id IN (${placeholders}) AND kind = 'fetch' AND domain IS NOT NULL`
    )
    .all(...sessionIds) as { domain: string; session_id: string }[];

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

export function getEntityInstallSnippets(category: string, entityId: string): string[] {
  const rows = db
    .prepare(
      `SELECT DISTINCT m.install_snippet as snippet FROM mentions m
       JOIN sessions s ON s.session_id = m.session_id
       WHERE s.category = ? AND m.entity_id = ?
         AND m.install_snippet IS NOT NULL AND m.install_snippet != ''`
    )
    .all(category, entityId) as { snippet: string }[];
  return rows.map((r) => r.snippet);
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
}

export function getFixes(category: string): FixRow[] {
  const rows = db
    .prepare(
      `SELECT id, rank, title, action, why, model_urls_json, uplift_estimate, surface_tag
       FROM fixes WHERE category = ? ORDER BY rank ASC`
    )
    .all(category) as {
    id: number;
    rank: number;
    title: string;
    action: string;
    why: string | null;
    model_urls_json: string;
    uplift_estimate: string | null;
    surface_tag: string | null;
  }[];
  return rows.map((r) => ({
    ...r,
    model_urls: JSON.parse(r.model_urls_json || "[]"),
  }));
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

export function getPagesFiltered(
  category: string,
  opts: { tag?: string; vertical?: string } = {}
): FilteredPageRow[] {
  const brandEntityId = getBrandEntityId(category);
  const resolveTag = buildDomainTagResolver(category);

  let sql = `
    SELECT src.url as url, src.domain as domain, src.session_id as session_id
    FROM sources src
    JOIN sessions s ON s.session_id = src.session_id
    WHERE s.category = ? AND src.kind = 'fetch'
  `;
  const params: (string | number)[] = [category];
  if (opts.vertical) {
    sql += ` AND s.vertical = ?`;
    params.push(opts.vertical);
  }

  const rows = db.prepare(sql).all(...params) as { url: string; domain: string | null; session_id: string }[];

  const bySessionMentions = new Map<string, RawMentionRow[]>();
  const allSessionIds = [...new Set(rows.map((r) => r.session_id))];
  if (allSessionIds.length > 0) {
    const placeholders = allSessionIds.map(() => "?").join(",");
    const mentions = db
      .prepare(
        `SELECT session_id, entity_id, raw_name, position, framing FROM mentions
         WHERE session_id IN (${placeholders})`
      )
      .all(...allSessionIds) as RawMentionRow[];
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
      const name = winner ? winner.raw_name : "(no recommendation)";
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
