// Mirrors one category's local SQLite data (categories/entities/sessions/
// mentions/sources) into Supabase, so it becomes a live remote copy of
// everything ingested - not just the aggregated metrics_cache. Called after
// every ingest (CLI, build step, and the "Refresh data" / Search-triggered
// paths) so Supabase stays the online system of record.
import { db } from "./db";
import { getEnv } from "./env";
import { deriveFixId } from "./fixId";
import { loadAuthoredFixIds } from "./fixIdAuthored";
import type { SupabaseRunRow } from "./supabase";

interface LocalCategoryRow {
  slug: string;
  brand: string;
  brand_domain: string;
  config_json: string;
}
interface LocalEntityRow {
  id: string;
  category: string;
  name: string;
  role: string;
  domains_json: string;
  aliases_json: string;
}
interface LocalSessionRow {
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
interface LocalMentionRow {
  session_id: string;
  entity_id: string | null;
  raw_name: string;
  position: number;
  framing: string;
  reason: string | null;
  install_snippet: string | null;
}
interface LocalSourceRow {
  session_id: string;
  seq: number;
  kind: string;
  url: string;
  domain: string | null;
  path: string | null;
  query: string | null;
  title: string | null;
  used_for: string | null;
  cited_in_answer: number;
}
interface LocalVerticalRow {
  slug: string;
  name: string;
  audience: string | null;
  headline_question: string | null;
}
interface LocalQuestionRow {
  id: string;
  vertical: string;
  intent: string | null;
  phrasing_a: string | null;
  phrasing_b: string | null;
  phrasing_c: string | null;
}
interface LocalDomainTagRow {
  domain: string;
  tag: string;
  label: string | null;
  entity_id: string | null;
}
interface LocalFixRow {
  rank: number;
  title: string;
  action: string;
  why: string | null;
  model_urls_json: string;
  uplift_estimate: string | null;
  surface_tag: string | null;
}

export async function syncCategoryRawDataToSupabase(
  category: string
): Promise<{ synced: boolean; reason?: string }> {
  if (!getEnv("SUPABASE_URL") || !getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
    return { synced: false, reason: "Supabase not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing)" };
  }

  const categoryRow = db
    .prepare(`SELECT slug, brand, brand_domain, config_json FROM categories WHERE slug = ?`)
    .get(category) as LocalCategoryRow | undefined;
  if (!categoryRow) return { synced: false, reason: `Category "${category}" not found locally` };

  // Demo/seeded categories default to is_demo=true; only a config that
  // explicitly sets "is_demo": false (real, paying clients) overrides that.
  let isDemo = true;
  try {
    const parsedConfig = JSON.parse(categoryRow.config_json) as { is_demo?: boolean };
    if (parsedConfig.is_demo === false) isDemo = false;
  } catch {
    // Malformed config_json - fall back to the safe default (demo).
  }

  const entities = db
    .prepare(`SELECT id, category, name, role, domains_json, aliases_json FROM entities WHERE category = ?`)
    .all(category) as LocalEntityRow[];

  const rawRuns = db
    .prepare(
      `SELECT run_id, category, started_at, finished_at, runner, git_sha, category_hash,
              config_hash, config_json, task_set, question_ids_json, control_set,
              control_question_ids_json, is_legacy, metrics_json
       FROM runs WHERE category = ? ORDER BY started_at ASC`
    )
    .all(category) as Array<Omit<SupabaseRunRow, "is_legacy"> & { is_legacy: number }>;
  const runs: SupabaseRunRow[] = rawRuns.map((run) => ({ ...run, is_legacy: Boolean(run.is_legacy) }));

  const sessions = db
    .prepare(
      `SELECT session_id, category, vertical, question_id, phrasing_id, agent, model, prompt, asked_at,
              answer_summary, plan_text, runner, run_id, repeat_index, config_hash, config_json, raw_json
       FROM sessions WHERE category = ?`
    )
    .all(category) as LocalSessionRow[];

  const sessionIds = sessions.map((s) => s.session_id);
  let mentions: (LocalMentionRow & { category: string })[] = [];
  let sources: (Omit<LocalSourceRow, "cited_in_answer"> & { category: string; cited_in_answer: boolean })[] = [];

  if (sessionIds.length > 0) {
    const placeholders = sessionIds.map(() => "?").join(",");
    const rawMentions = db
      .prepare(
        `SELECT session_id, entity_id, raw_name, position, framing, reason, install_snippet
         FROM mentions WHERE session_id IN (${placeholders})`
      )
      .all(...sessionIds) as LocalMentionRow[];
    mentions = rawMentions.map((m) => ({ ...m, category }));

    const rawSources = db
      .prepare(
        `SELECT session_id, seq, kind, url, domain, path, query, title, used_for, cited_in_answer
         FROM sources WHERE session_id IN (${placeholders})`
      )
      .all(...sessionIds) as LocalSourceRow[];
    sources = rawSources.map((s) => ({ ...s, category, cited_in_answer: !!s.cited_in_answer }));
  }

  const localVerticals = db
    .prepare(`SELECT slug, name, audience, headline_question FROM verticals WHERE category = ?`)
    .all(category) as LocalVerticalRow[];
  const verticals = localVerticals.map((v) => ({ ...v, category }));

  const localQuestions = db
    .prepare(
      `SELECT id, vertical, intent, phrasing_a, phrasing_b, phrasing_c FROM questions WHERE category = ?`
    )
    .all(category) as LocalQuestionRow[];
  const questions = localQuestions.map((q) => ({ ...q, category }));

  const localDomainTags = db
    .prepare(`SELECT domain, tag, label, entity_id FROM domain_tags WHERE category = ?`)
    .all(category) as LocalDomainTagRow[];
  const domainTags = localDomainTags.map((d) => ({ ...d, category }));

  const localFixes = db
    .prepare(
      `SELECT rank, title, action, why, model_urls_json, uplift_estimate, surface_tag FROM fixes WHERE category = ? ORDER BY rank ASC`
    )
    .all(category) as LocalFixRow[];
  const authoredFixIds = loadAuthoredFixIds(category);
  const fixes = localFixes.map((f) => ({
    ...f,
    category,
    fix_id: authoredFixIds.get(f.title) ?? deriveFixId(category, f.title),
  }));
  const fixIds = new Set(fixes.map((f) => f.fix_id));
  if (fixIds.size !== fixes.length) throw new Error(`Duplicate fix ids in ${category} - each fix needs a unique id.`);

  const supabaseModule = await import("./supabase");
  await supabaseModule.syncCategoryDataToSupabase({
    category: { ...categoryRow, is_demo: isDemo },
    runs,
    entities,
    sessions,
    mentions,
    sources,
    verticals,
    questions,
    domainTags,
    fixes,
  });
  return { synced: true };
}
