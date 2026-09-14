// Mirrors one category's local SQLite data (categories/entities/sessions/
// mentions/sources) into Supabase, so it becomes a live remote copy of
// everything ingested - not just the aggregated metrics_cache. Called after
// every ingest (CLI, build step, and the "Refresh data" / Search-triggered
// paths) so Supabase stays the online system of record.
import { db } from "./db";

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

export async function syncCategoryRawDataToSupabase(
  category: string
): Promise<{ synced: boolean; reason?: string }> {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { synced: false, reason: "Supabase not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing)" };
  }

  const categoryRow = db
    .prepare(`SELECT slug, brand, brand_domain, config_json FROM categories WHERE slug = ?`)
    .get(category) as LocalCategoryRow | undefined;
  if (!categoryRow) return { synced: false, reason: `Category "${category}" not found locally` };

  const entities = db
    .prepare(`SELECT id, category, name, role, domains_json, aliases_json FROM entities WHERE category = ?`)
    .all(category) as LocalEntityRow[];

  const sessions = db
    .prepare(
      `SELECT session_id, category, vertical, question_id, phrasing_id, agent, model, prompt, asked_at,
              answer_summary, plan_text, runner, raw_json FROM sessions WHERE category = ?`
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

  const supabaseModule = await import("./supabase");
  await supabaseModule.syncCategoryDataToSupabase({ category: categoryRow, entities, sessions, mentions, sources });
  return { synced: true };
}
