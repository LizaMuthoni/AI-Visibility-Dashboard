// npm run aggregate -- --category cloudinary
//
// Reads sessions/mentions/sources for a category out of data/kordi.db and
// writes a set of precomputed metrics into metrics_cache, keyed by:
//   overview, visibility, visibility_by_vertical, visibility_by_question,
//   sources, registries, pages, searches, agents, fix_candidates,
//   stack_profiles (from data/profile-sessions/<category>/, see runner/profiles.ts)
//
// Also syncs metrics to Supabase if configured.
//
// lib/metrics.ts exposes typed getters that read these back out for the app.

import path from "node:path";
import { fileURLToPath } from "node:url";
import { db, ensureSchema } from "../lib/db";
import { domainMatchesAny, findDomainMatch, resolveSourceTag, isPlaceholderDomain } from "../lib/domains";
import { computeRunMetrics, type RunMetricMention, type RunMetricSession } from "../lib/run-metrics";
import { computeRegistryCoverage, readPackageInventory, type RegistryEntity } from "../lib/registries";
import { generateFixCandidates, type CandidateSession } from "../lib/opportunities";
import { CODING_AGENT_REGISTRY, getAgentTier, type AgentTier } from "../lib/agents";
import { groupCachePrefix } from "../lib/agentGroup";
import { computeStackProfileMetrics, type ProfileEntity, type ProfileSessionInput } from "../lib/profileMetrics";
import { activeProfiles } from "../lib/stackProfiles";
import { builtItself } from "../lib/builtItself";
import { mergeProfileGaps, profileGapCandidates } from "../lib/profileGaps";
import type { FixCandidates } from "../lib/opportunities";
import { computeMeasuredInstalls, isSandboxSession, type MeasuredSession } from "../lib/measuredInstalls";
import { sessionContext, validateSession } from "../lib/sessionValidation";
import type { CategoryConfig, KordiSession } from "../lib/types";

// Load .env.local if it exists (for Supabase credentials)
import fs from "node:fs";
if (fs.existsSync(path.join(process.cwd(), ".env.local"))) {
  const envContent = fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf-8");
  envContent.split("\n").forEach((line) => {
    const [key, ...rest] = line.split("=");
    if (key && key.trim() && !key.startsWith("#")) {
      process.env[key.trim()] = rest.join("=").trim();
    }
  });
}

// Lazy-load Supabase sync if available
let syncMetricToSupabase: ((category: string, key: string, value: unknown) => Promise<void>) | null = null;
let insertMetricsSnapshot:
  | ((category: string, snapshot: { computed_at: string; n_sessions: number; brand_first_pct: number; brand_seen_pct: number; n_sites_read: number }) => Promise<void>)
  | null = null;

async function loadSupabaseIfAvailable() {
  if (syncMetricToSupabase) return; // Already loaded
  try {
    if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
      console.warn("⚠️  Supabase not configured; metrics will only be written to local database");
      return;
    }
    const supabaseModule = await import("../lib/supabase");
    syncMetricToSupabase = supabaseModule.syncMetricToSupabase;
    insertMetricsSnapshot = supabaseModule.insertMetricsSnapshot;
  } catch (err) {
    const error = err as Error;
    console.warn(`⚠️  Could not load Supabase (${error.message}); metrics will only be written to local database`);
  }
}

function parseArgs(argv: string[]) {
  const args: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        args[key] = next;
        i++;
      } else {
        args[key] = "true";
      }
    }
  }
  return args;
}

interface EntityRow {
  id: string;
  category: string;
  name: string;
  role: "brand" | "competitor";
  domains_json: string;
  aliases_json: string;
}

interface SessionRow {
  session_id: string;
  category: string;
  run_id: string | null;
  repeat_index: number;
  vertical: string;
  question_id: string;
  phrasing_id: string;
  agent: string;
  model: string;
  runner: string;
  raw_json: string;
}

interface MentionRow {
  session_id: string;
  entity_id: string | null;
  raw_name: string;
  position: number;
  framing: string;
  reason: string | null;
}

interface SourceRow {
  session_id: string;
  seq: number;
  kind: string;
  url: string;
  domain: string | null;
  path: string | null;
  query: string | null;
  cited_in_answer: number;
}

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

/** Per-entity first/seen/sov numbers over an arbitrary slice of sessions + mentions. */
function computeEntityVisibility(
  sessionIds: string[],
  mentions: MentionRow[],
  entities: EntityRow[]
) {
  const total = sessionIds.length;
  const mentionsBySession = new Map<string, MentionRow[]>();
  for (const m of mentions) {
    if (!mentionsBySession.has(m.session_id)) mentionsBySession.set(m.session_id, []);
    mentionsBySession.get(m.session_id)!.push(m);
  }

  const firstBySessionEntity = new Map<string, string>(); // session_id -> entity_id that "won" (position 1, recommended)
  for (const [sid, ms] of mentionsBySession) {
    const winner = ms.find((m) => m.position === 1 && m.framing === "recommended");
    if (winner?.entity_id) firstBySessionEntity.set(sid, winner.entity_id);
  }
  const totalFirsts = firstBySessionEntity.size;

  const stats = entities.map((e) => {
    let nFirst = 0;
    let nSeen = 0;
    for (const sid of sessionIds) {
      const ms = mentionsBySession.get(sid) ?? [];
      const seen = ms.some((m) => m.entity_id === e.id);
      if (seen) nSeen++;
      if (firstBySessionEntity.get(sid) === e.id) nFirst++;
    }
    return {
      entity_id: e.id,
      name: e.name,
      role: e.role,
      n_first: nFirst,
      n_seen: nSeen,
      first_pct: total > 0 ? nFirst / total : 0,
      seen_pct: total > 0 ? nSeen / total : 0,
      sov_pct: totalFirsts > 0 ? nFirst / totalFirsts : 0,
    };
  });

  stats.sort((a, b) => b.first_pct - a.first_pct || b.seen_pct - a.seen_pct);
  return stats;
}

// Writes the pooled metrics (unprefixed keys, used by the API/MCP/chat) and
// one copy per agent group under "coding-agent:" / "model:" prefixes, which
// the dashboard pages read.
export async function aggregateCategory(slug: string) {
  await aggregateScope(slug, null);
  await aggregateScope(slug, "coding-agent");
  await aggregateScope(slug, "model");
  await aggregateStackProfiles(slug);
}

// Older Claude Code sessions carry the legacy id; they count as Claude Code here.
const PROFILE_AGENT_ALIASES: Record<string, string> = { "claude-code": "claude-code-sdk" };

/** Profile runs (data/profile-sessions/<slug>/) against the same coding agents' runs with no profile. */
async function aggregateStackProfiles(slug: string) {
  await loadSupabaseIfAvailable();
  const categoryRow = db.prepare(`SELECT config_json FROM categories WHERE slug = ?`).get(slug) as { config_json: string } | undefined;
  if (!categoryRow) return;
  const context = sessionContext(JSON.parse(categoryRow.config_json) as CategoryConfig);

  const toInput = (s: KordiSession, profile: string | null): ProfileSessionInput => ({
    session_id: s.session_id,
    agent: PROFILE_AGENT_ALIASES[s.agent] ?? s.agent,
    model: s.model,
    question_id: s.question_id,
    answer_summary: s.answer_summary,
    vendors: s.vendors,
    installed: s.installed ?? null,
    stack_profile: profile,
  });

  const baseline = (db.prepare(`SELECT agent, runner, raw_json FROM sessions WHERE category = ?`).all(slug) as { agent: string; runner: string; raw_json: string }[])
    .filter((row) => getAgentTier(row.agent) === "coding-agent" && !isSandboxSession(row))
    .map((row) => toInput(JSON.parse(row.raw_json) as KordiSession, null));

  const dir = path.join(process.cwd(), "data", "profile-sessions", slug);
  const profiled: ProfileSessionInput[] = [];
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort() : [];
  for (const file of files) {
    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(path.join(dir, file), "utf-8"));
    } catch (err) {
      console.warn(`  skipping profile session ${file}: invalid JSON (${(err as Error).message})`);
      continue;
    }
    const errors = validateSession(raw, context, file);
    const session = raw as KordiSession;
    if (!session.stack_profile) errors.push("stack_profile is missing; sessions with no profile belong in data/sessions/.");
    if (errors.length > 0) {
      console.warn(`  skipping profile session ${file}:\n${errors.map((e) => `    - ${e}`).join("\n")}`);
      continue;
    }
    if (getAgentTier(session.agent) !== "coding-agent") continue;
    profiled.push(toInput(session, session.stack_profile ?? null));
  }

  const entities = (db.prepare(`SELECT id, name, role, domains_json, aliases_json FROM entities WHERE category = ?`).all(slug) as {
    id: string;
    name: string;
    role: string;
    domains_json: string;
    aliases_json: string | null;
  }[]).map((e): ProfileEntity => ({ id: e.id, name: e.name, role: e.role, domains: JSON.parse(e.domains_json), aliases: JSON.parse(e.aliases_json ?? "[]") }));

  const metrics = computeStackProfileMetrics({
    sessions: [...baseline, ...profiled],
    entities,
    profileIds: activeProfiles(slug).map((p) => p.id),
    agentOrder: CODING_AGENT_REGISTRY.map((a) => a.id),
  });

  const value = JSON.stringify(metrics);
  db.prepare(`INSERT OR REPLACE INTO metrics_cache (category, key, value_json, computed_at) VALUES (?, ?, ?, ?)`).run(slug, "stack_profiles", value, new Date().toISOString());
  if (syncMetricToSupabase) {
    try {
      await syncMetricToSupabase(slug, "stack_profiles", metrics);
    } catch (err) {
      console.error(`  Failed to sync stack_profiles to Supabase:`, (err as Error).message);
    }
  }
  console.log(`  wrote metrics_cache: stack_profiles (${profiled.length} profile sessions, ${baseline.length} baseline)`);

  // CM-08: stacks where the client is installed clearly less often than with
  // no setup join the fix candidates (lib/profileGaps.ts), replacing the last
  // run's. The pooled pass wrote fix_candidates just before this.
  const storedRow = db.prepare(`SELECT value_json FROM metrics_cache WHERE category = ? AND key = 'fix_candidates'`).get(slug) as
    | { value_json: string }
    | undefined;
  if (!storedRow) return;
  const stored = JSON.parse(storedRow.value_json) as FixCandidates;
  const gaps = profileGapCandidates({
    metrics,
    profiles: activeProfiles(slug),
    agentLabels: Object.fromEntries(CODING_AGENT_REGISTRY.map((a) => [a.id, a.label])),
    totalSessions: stored.n_sessions + profiled.length,
  });
  const fixes = db.prepare(`SELECT rank, title FROM fixes WHERE category = ?`).all(slug) as { rank: number; title: string }[];
  const merged = mergeProfileGaps(stored, gaps, fixes);
  db.prepare(`INSERT OR REPLACE INTO metrics_cache (category, key, value_json, computed_at) VALUES (?, ?, ?, ?)`).run(slug, "fix_candidates", JSON.stringify(merged), new Date().toISOString());
  if (syncMetricToSupabase) {
    try {
      await syncMetricToSupabase(slug, "fix_candidates", merged);
    } catch (err) {
      console.error(`  Failed to sync fix_candidates to Supabase:`, (err as Error).message);
    }
  }
  console.log(`  fix_candidates: ${gaps.length} from tech-stack gaps`);
}

async function aggregateScope(slug: string, group: AgentTier | null) {
  // Idempotent - also called directly by callers that skip main() (API
  // refresh route, build-db/transform scripts), so Supabase sync/snapshot
  // works regardless of entry point.
  await loadSupabaseIfAvailable();

  const categoryRow = db
    .prepare(`SELECT slug, brand, brand_domain, config_json FROM categories WHERE slug = ?`)
    .get(slug) as { slug: string; brand: string; brand_domain: string; config_json: string } | undefined;

  if (!categoryRow) {
    throw new Error(
      `No category "${slug}" in the database. Run "npm run ingest -- --category ${slug}" first.`
    );
  }

  console.log(`Aggregating metrics for "${slug}"${group ? ` (${group})` : ""}...`);

  const entities = db
    .prepare(`SELECT * FROM entities WHERE category = ?`)
    .all(slug) as EntityRow[];
  const brandEntity = entities.find((e) => e.role === "brand");

  const allSessions = (db
    .prepare(`SELECT * FROM sessions WHERE category = ?`)
    .all(slug) as SessionRow[]).filter((s) => group === null || getAgentTier(s.agent) === group);
  const allSessionIds = allSessions.map((s) => s.session_id);
  const allMentions =
    allSessionIds.length > 0
      ? (db
          .prepare(
            `SELECT session_id, entity_id, raw_name, position, framing, reason
             FROM mentions WHERE session_id IN (${allSessionIds.map(() => "?").join(",")})`
          )
          .all(...allSessionIds) as MentionRow[])
      : [];

  // J-10: answer numbers (Installed, Considered and everything built on them)
  // come from answer sessions only. Sandbox builds record a real install and
  // are summarised on their own as measured_installs.
  const sessions = allSessions.filter((s) => !isSandboxSession(s));
  const sessionIds = sessions.map((s) => s.session_id);
  const total = sessionIds.length;
  const answerIds = new Set(sessionIds);
  const mentions = allMentions.filter((m) => answerIds.has(m.session_id));

  const runRows = db
    .prepare(`SELECT run_id, control_set, control_question_ids_json FROM runs WHERE category = ?`)
    .all(slug) as { run_id: string; control_set: string | null; control_question_ids_json: string }[];
  const mentionRows = allMentions;
  for (const run of group === null ? runRows : []) {
    const runSessions = allSessions.filter((session) => session.run_id === run.run_id);
    const runSessionIds = new Set(runSessions.map((session) => session.session_id));
    const runMentions = mentionRows.filter((mention) => runSessionIds.has(mention.session_id));
    let controlQuestionIds: string[] = [];
    try {
      controlQuestionIds = JSON.parse(run.control_question_ids_json || "[]");
    } catch {
      controlQuestionIds = [];
    }
    const runMetrics = computeRunMetrics(
      runSessions as RunMetricSession[],
      runMentions as RunMetricMention[],
      brandEntity?.id ?? null,
      run.control_set,
      controlQuestionIds
    );
    db.prepare(`UPDATE runs SET metrics_json = ? WHERE run_id = ?`).run(JSON.stringify(runMetrics), run.run_id);
    const valueStr = JSON.stringify(runMetrics);
    db.prepare(
      `INSERT OR REPLACE INTO metrics_cache (category, key, value_json, computed_at) VALUES (?, ?, ?, ?)`
    ).run(slug, `run:${run.run_id}`, valueStr, new Date().toISOString());
    if (syncMetricToSupabase) {
      try {
        await syncMetricToSupabase(slug, `run:${run.run_id}`, runMetrics);
      } catch (err) {
        console.error(`  Failed to sync run metrics for ${run.run_id}:`, (err as Error).message);
      }
    }
  }

  const sources =
    total > 0
      ? (db
          .prepare(
            `SELECT session_id, seq, kind, url, domain, path, query, cited_in_answer
             FROM sources WHERE session_id IN (${sessionIds.map(() => "?").join(",")})`
          )
          .all(...sessionIds) as SourceRow[])
      : [];

  const domainTagRows = db
    .prepare(`SELECT domain, tag, label, entity_id FROM domain_tags WHERE category = ?`)
    .all(slug) as { domain: string; tag: string; label: string | null; entity_id: string | null }[];
  const domainTagMap = new Map(domainTagRows.map((r) => [r.domain, r]));

  const entityByDomain = new Map<string, EntityRow>();
  for (const e of entities) {
    for (const d of JSON.parse(e.domains_json) as string[]) {
      entityByDomain.set(d.replace(/^www\./i, "").toLowerCase(), e);
    }
  }

  const now = new Date().toISOString();
  const write = db.prepare(
    `INSERT OR REPLACE INTO metrics_cache (category, key, value_json, computed_at) VALUES (?, ?, ?, ?)`
  );

  // Helper to write locally and sync to Supabase
  const writeAndSync = async (baseKey: string, value: unknown) => {
    const key = group ? `${groupCachePrefix(group)}${baseKey}` : baseKey;
    const valueStr = JSON.stringify(value);
    write.run(slug, key, valueStr, now);
    if (syncMetricToSupabase) {
      try {
        await syncMetricToSupabase(slug, key, value);
      } catch (err) {
        console.error(`  ⚠️  Failed to sync ${key} to Supabase:`, (err as Error).message);
        // Continue anyway - local database has the metrics
      }
    }
  };

  // ---- overview -----------------------------------------------------------

  const fetchSources = sources.filter((s) => s.kind === "fetch" && !isPlaceholderDomain(s.domain));
  const distinctFetchDomains = new Set(fetchSources.map((s) => s.domain).filter(Boolean));
  const brandDomains = new Set(
    [categoryRow.brand_domain, ...(brandEntity ? (JSON.parse(brandEntity.domains_json) as string[]) : [])]
      .map((d) => d.replace(/^www\./i, "").toLowerCase())
  );
  const notBrandReads = fetchSources.filter(
    (s) => s.domain && !domainMatchesAny(s.domain, brandDomains)
  );
  const pctReadsNotBrand = fetchSources.length > 0 ? notBrandReads.length / fetchSources.length : 0;

  const overallVisibility = computeEntityVisibility(sessionIds, mentions, entities);
  const brandVisibility = brandEntity
    ? overallVisibility.find((v) => v.entity_id === brandEntity.id)
    : undefined;

  // J-13: sessions where the agent's first choice was building it itself
  // (a do-it-yourself option or a custom build) rather than a product.
  // EntityRow types role as brand/competitor, but categories also define "diy" entities.
  const diyIds = new Set(entities.filter((e) => (e.role as string) === "diy").map((e) => e.id));
  const winnerBySession = new Map<string, MentionRow>();
  for (const m of mentions) if (m.position === 1 && m.framing === "recommended" && !winnerBySession.has(m.session_id)) winnerBySession.set(m.session_id, m);
  const nBuiltItself = sessionIds.filter((id) => {
    const w = winnerBySession.get(id);
    return builtItself(w ? { name: w.raw_name, entity_id: w.entity_id } : null, diyIds);
  }).length;

  const measuredInstalls = computeMeasuredInstalls(
    allSessions.filter(isSandboxSession).map((s) => {
      let raw: Partial<MeasuredSession> = {};
      try {
        raw = JSON.parse(s.raw_json);
      } catch {
        raw = {};
      }
      return { session_id: s.session_id, runner: s.runner, installed: raw.installed, configured_correctly: raw.configured_correctly, task_completed: raw.task_completed, install_trace: raw.install_trace };
    }),
    new Map(allMentions.filter((m) => m.position === 1 && m.framing === "recommended").map((m) => [m.session_id, m.entity_id])),
    brandEntity?.id ?? null,
    new Map(entities.map((e) => [e.id, e.name])),
    allMentions.reduce((seen, m) => {
      if (m.entity_id) seen.set(m.session_id, (seen.get(m.session_id) ?? new Set<string>()).add(m.entity_id));
      return seen;
    }, new Map<string, Set<string>>())
  );

  const overview = {
    n_sessions: total,
    n_questions: new Set(sessions.map((s) => s.question_id)).size,
    n_agents: new Set(sessions.map((s) => s.agent)).size,
    n_sites_read: distinctFetchDomains.size,
    pct_reads_not_brand: pctReadsNotBrand,
    brand_first_pct: brandVisibility?.first_pct ?? 0,
    brand_seen_pct: brandVisibility?.seen_pct ?? 0,
    n_built_itself: nBuiltItself,
    built_itself_pct: total > 0 ? nBuiltItself / total : 0,
    measured_installs: measuredInstalls,
    brand_entity_id: brandEntity?.id ?? null,
    brand_name: categoryRow.brand,
  };
  await writeAndSync("overview", overview);

  if (insertMetricsSnapshot && group === null) {
    try {
      await insertMetricsSnapshot(slug, {
        computed_at: now,
        n_sessions: overview.n_sessions,
        brand_first_pct: overview.brand_first_pct,
        brand_seen_pct: overview.brand_seen_pct,
        n_sites_read: overview.n_sites_read,
      });
    } catch (err) {
      console.error(`  ⚠️  Failed to insert metrics snapshot:`, (err as Error).message);
    }
  }

  // ---- visibility -----------------------------------------------------------

  await writeAndSync("visibility", overallVisibility);

  // ---- visibility_by_vertical -------------------------------------------

  const verticalSlugs = [...new Set(sessions.map((s) => s.vertical))].sort();
  const visibilityByVertical = verticalSlugs.map((vertical) => {
    const vSessionIds = sessions.filter((s) => s.vertical === vertical).map((s) => s.session_id);
    const vMentions = mentions.filter((m) => vSessionIds.includes(m.session_id));
    const stats = computeEntityVisibility(vSessionIds, vMentions, entities);
    let brandRank: number | null = null;
    if (brandEntity) {
      const idx = stats.findIndex((s) => s.entity_id === brandEntity.id);
      brandRank = idx >= 0 ? idx + 1 : null;
    }
    const label =
      brandRank === 1
        ? "you are installed most often"
        : brandRank
        ? `${ordinal(brandRank)} most installed`
        : "not considered";
    return {
      vertical,
      n_sessions: vSessionIds.length,
      entities: stats,
      brand_rank: brandRank,
      label,
    };
  });
  await writeAndSync("visibility_by_vertical", visibilityByVertical);

  // ---- visibility_by_question ---------------------------------------------

  const mentionsBySession = new Map<string, MentionRow[]>();
  for (const m of mentions) {
    if (!mentionsBySession.has(m.session_id)) mentionsBySession.set(m.session_id, []);
    mentionsBySession.get(m.session_id)!.push(m);
  }

  const questionIds = [...new Set(sessions.map((s) => s.question_id))].sort();
  const visibilityByQuestion = questionIds.map((questionId) => {
    const qSessions = sessions.filter((s) => s.question_id === questionId);
    const phrasings: Record<
      string,
      {
        session_id: string;
        winner: string | null;
        brand_position: number | null;
        n_sessions: number;
        winner_count: number;
        brand_first_count: number;
      } | null
    > = { a: null, b: null, c: null };

    // Every session for this phrasing counts: the cell reports the most common
    // winner, how many sessions picked it, and how often the brand was first.
    // session_id is one session that picked that winner, for drill-down.
    for (const phrasingId of new Set(qSessions.map((s) => s.phrasing_id))) {
      const pSessions = qSessions.filter((s) => s.phrasing_id === phrasingId);
      const perSession = pSessions.map((s) => {
        const ms = (mentionsBySession.get(s.session_id) ?? []).slice().sort((a, b) => a.position - b.position);
        const winnerMention = ms.find((m) => m.position === 1 && m.framing === "recommended") ?? ms[0];
        const brandMention = brandEntity ? ms.find((m) => m.entity_id === brandEntity.id) : undefined;
        return {
          session_id: s.session_id,
          winner: winnerMention ? winnerMention.raw_name : null,
          brand_position: brandMention ? brandMention.position : null,
        };
      });
      const winnerCounts = new Map<string, number>();
      for (const r of perSession) if (r.winner) winnerCounts.set(r.winner, (winnerCounts.get(r.winner) ?? 0) + 1);
      const topWinner = [...winnerCounts.entries()].sort((a, b) => b[1] - a[1])[0];
      const rep = perSession.find((r) => r.winner === topWinner?.[0]) ?? perSession[0];
      phrasings[phrasingId] = {
        session_id: rep.session_id,
        winner: topWinner?.[0] ?? null,
        brand_position: rep.brand_position,
        n_sessions: perSession.length,
        winner_count: topWinner?.[1] ?? 0,
        brand_first_count: perSession.filter((r) => r.brand_position === 1).length,
      };
    }

    return { question_id: questionId, vertical: qSessions[0]?.vertical ?? null, phrasings };
  });
  await writeAndSync("visibility_by_question", visibilityByQuestion);

  // ---- sources --------------------------------------------------------------

  const fetchByDomain = new Map<string, SourceRow[]>();
  for (const s of fetchSources) {
    if (!s.domain) continue;
    if (!fetchByDomain.has(s.domain)) fetchByDomain.set(s.domain, []);
    fetchByDomain.get(s.domain)!.push(s);
  }

  // Domain tag derivation order (most to least specific):
  //   1. entity match - a domain that equals or is a subdomain of a known
  //      entity's domain. Brand -> "yours", competitor -> "rival",
  //      diy -> "diy". Other roles (e.g. "platform") don't produce a tag
  //      here and fall through to domain_hints.
  //   2. domain_hints from the category file (exact or subdomain match).
  //   3. built-in source type from lib/domains.ts (code host, docs,
  //      community, comparison, ...), so no domain is left unclassified.
  const tagSessions = new Map<string, Set<string>>();

  const sourcesOut = [...fetchByDomain.entries()]
    .map(([domain, rows]) => {
      const sessionsWithDomain = new Set(rows.map((r) => r.session_id));
      const pathCounts = new Map<string, number>();
      for (const r of rows) {
        const p = r.path ?? r.url;
        pathCounts.set(p, (pathCounts.get(p) ?? 0) + 1);
      }
      const topPages = [...pathCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([path, count]) => ({ path, count }));

      const citedSessions = new Set(
        rows.filter((r) => r.cited_in_answer === 1).map((r) => r.session_id)
      );
      const pctCited = sessionsWithDomain.size > 0 ? citedSessions.size / sessionsWithDomain.size : 0;

      const tagRow = findDomainMatch(domain, domainTagMap);
      const matchedEntity = findDomainMatch(domain, entityByDomain);
      const tag = resolveSourceTag(matchedEntity?.role, tagRow?.tag, domain);

      if (!tagSessions.has(tag)) tagSessions.set(tag, new Set());
      for (const sid of sessionsWithDomain) tagSessions.get(tag)!.add(sid);

      // When the tag came from an entity match (not domain_hints) and no
      // explicit label is configured in domain_tags, fall back to a
      // role-based default label so the UI never shows a bare tag.
      let label = tagRow?.label ?? null;
      if (!label && matchedEntity) {
        if (tag === "yours") label = "your site";
        else if (tag === "rival") label = `competitor (${matchedEntity.name})`;
        else if (tag === "diy") label = "open-source, self-hosted";
      }

      return {
        domain,
        pct_sessions: total > 0 ? sessionsWithDomain.size / total : 0,
        n_pages: rows.length,
        top_pages: topPages,
        tag,
        label,
        entity_id: tagRow?.entity_id ?? matchedEntity?.id ?? null,
        entity_name: matchedEntity?.name ?? null,
        pct_cited: pctCited,
      };
    })
    .sort((a, b) => b.pct_sessions - a.pct_sessions);
  await writeAndSync("sources", sourcesOut);

  // ---- registries -----------------------------------------------------------
  // Package registry coverage (lib/registries.ts). The entities table has no
  // room for the `packages` inventory, so it is read from the category file
  // as stored at ingest.

  const configEntities = (JSON.parse(categoryRow.config_json).entities ?? []) as {
    id?: string;
    name: string;
    packages?: unknown;
  }[];
  const registryEntities: RegistryEntity[] = entities.map((e) => ({
    id: e.id,
    name: e.name,
    role: e.role,
    aliases: JSON.parse(e.aliases_json) as string[],
    packages: readPackageInventory(configEntities.find((c) => (c.id ?? c.name) === e.id || c.name === e.name)?.packages),
  }));
  const registriesOut = computeRegistryCoverage(fetchSources, total, registryEntities);
  await writeAndSync("registries", registriesOut);

  // ---- tag_summary --------------------------------------------------------
  // For each domain tag, the % of sessions that opened at least one page
  // carrying that tag (a session can count toward more than one tag).

  const tagSummaryOut = [...tagSessions.entries()]
    .map(([tag, sids]) => ({
      tag,
      n_sessions: sids.size,
      pct_sessions: total > 0 ? sids.size / total : 0,
    }))
    .sort((a, b) => b.pct_sessions - a.pct_sessions);
  await writeAndSync("tag_summary", tagSummaryOut);

  // ---- pages ------------------------------------------------------------

  const byUrl = new Map<string, SourceRow[]>();
  for (const s of fetchSources) {
    if (!byUrl.has(s.url)) byUrl.set(s.url, []);
    byUrl.get(s.url)!.push(s);
  }

  const pagesOut = [...byUrl.entries()]
    .map(([url, rows]) => {
      const sessionsForUrl = [...new Set(rows.map((r) => r.session_id))];
      const winnerCounts = new Map<string, number>();
      for (const sid of sessionsForUrl) {
        const ms = mentionsBySession.get(sid) ?? [];
        const winner = ms.find((m) => m.position === 1 && m.framing === "recommended");
        const label = winner ? winner.raw_name : "(no recommendation)";
        winnerCounts.set(label, (winnerCounts.get(label) ?? 0) + 1);
      }
      const domain = rows[0]?.domain ?? null;
      return {
        url,
        domain,
        n_sessions: sessionsForUrl.length,
        winners: [...winnerCounts.entries()]
          .map(([name, count]) => ({ name, count }))
          .sort((a, b) => b.count - a.count),
      };
    })
    .sort((a, b) => b.n_sessions - a.n_sessions)
    .slice(0, 50);
  await writeAndSync("pages", pagesOut);

  // ---- searches ---------------------------------------------------------

  const searchSources = sources.filter((s) => s.kind === "search");
  const queryCounts = new Map<string, number>();
  for (const s of searchSources) {
    const q = (s.query ?? s.url.replace(/^search:\s*/i, "")).trim();
    if (!q) continue;
    queryCounts.set(q, (queryCounts.get(q) ?? 0) + 1);
  }
  const searchesOut = [...queryCounts.entries()]
    .map(([query, count]) => ({ query, count }))
    .sort((a, b) => b.count - a.count);
  await writeAndSync("searches", searchesOut);

  // ---- agents -------------------------------------------------------------

  const agentCounts = new Map<string, number>();
  for (const s of sessions) {
    agentCounts.set(s.agent, (agentCounts.get(s.agent) ?? 0) + 1);
  }
  const agentsOut = [...agentCounts.entries()]
    .map(([agent, count]) => ({ agent, count }))
    .sort((a, b) => b.count - a.count);
  await writeAndSync("agents", agentsOut);

  // ---- fix_candidates -----------------------------------------------------
  // Fix candidates generated from the sessions the brand lost (T-09,
  // lib/opportunities.ts). Reviewed ones are promoted into the fix list with
  // scripts/generate-fixes.ts. The fix list belongs to the category, not to an
  // agent group, so they are only computed in the pooled pass.

  if (group !== null) {
    console.log(`  wrote metrics_cache (${group}): overview, visibility, sources, registries, pages, searches, agents`);
    return;
  }

  const verticalNames = Object.fromEntries(
    (db.prepare(`SELECT slug, name FROM verticals WHERE category = ?`).all(slug) as { slug: string; name: string }[]).map((v) => [
      v.slug,
      v.name,
    ])
  );
  const fixRows = db
    .prepare(`SELECT rank, title, model_urls_json FROM fixes WHERE category = ?`)
    .all(slug) as { rank: number; title: string; model_urls_json: string }[];
  const outcomeFields = [
    "installed",
    "installed_evidence",
    "configured_correctly",
    "configured_correctly_evidence",
    "task_completed",
    "task_completed_evidence",
  ] as const;
  // Sandbox builds stay in: their install outcomes feed the setup-failed fixes.
  const candidateSessions: CandidateSession[] = allSessions.map((s) => {
    let raw: Record<string, unknown> = {};
    try {
      raw = JSON.parse(s.raw_json);
    } catch {
      raw = {};
    }
    const outcomes = Object.fromEntries(outcomeFields.filter((f) => f in raw).map((f) => [f, raw[f]]));
    return { session_id: s.session_id, question_id: s.question_id, vertical: s.vertical, runner: s.runner, ...outcomes };
  });
  const fixCandidates = generateFixCandidates({
    brand: { id: brandEntity?.id ?? null, name: categoryRow.brand, domains: [...brandDomains] },
    entities: entities.map((e) => ({ id: e.id, name: e.name, role: e.role, domains: JSON.parse(e.domains_json) as string[] })),
    tagFor: (domain) => {
      const row = findDomainMatch(domain, domainTagMap);
      return row ? { tag: row.tag, label: row.label } : null;
    },
    verticalNames,
    sessions: candidateSessions,
    mentions: allMentions,
    sources,
    fixes: fixRows.map((f) => ({
      rank: f.rank,
      title: f.title,
      urls: (JSON.parse(f.model_urls_json) as { url: string }[]).map((u) => u.url),
    })),
  });
  await writeAndSync("fix_candidates", fixCandidates);

  console.log(`  wrote metrics_cache: overview, visibility, visibility_by_vertical,`);
  console.log(`    visibility_by_question, sources, tag_summary, registries, pages, searches, agents,`);
  console.log(`    fix_candidates (${fixCandidates.candidates.length})`);
  console.log(`  (${total} sessions, ${entities.length} entities, ${sourcesOut.length} distinct fetch domains)`);
}

async function main() {
  ensureSchema();
  await loadSupabaseIfAvailable();
  const args = parseArgs(process.argv.slice(2));
  const category = args.category;
  if (!category) {
    console.error("Usage: npm run aggregate -- --category <slug>");
    process.exit(1);
  }
  await aggregateCategory(category);
}

const isMainModule =
  !!process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMainModule) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
