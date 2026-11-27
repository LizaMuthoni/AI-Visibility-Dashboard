// scripts/export-static.ts
//
// Builds a single self-contained static HTML snapshot of the Kordi
// dashboard for the "cloudinary" category, reading directly from
// data/kordi.db. All data needed to render all seven views (Overview,
// Prompts, Competitors [+ detail], Sources, Pages, Fix list, Sessions
// [+ detail]) is embedded as one JSON blob; a small client-side hash
// router renders the same views the Next.js app renders, from that
// blob alone - no server, no build step, no external requests besides
// Google Fonts.
//
// Usage: npx tsx scripts/export-static.ts [--category cloudinary] [--out docs/kordi-snapshot.html]

import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { resolveSourceTag } from "../lib/domains";

// ---------------------------------------------------------------------------
// domain matching (mirrors lib/domains.ts)
// ---------------------------------------------------------------------------

function domainMatchesKey(domain: string, key: string): boolean {
  if (!domain || !key) return false;
  return domain === key || domain.endsWith(`.${key}`);
}

function findDomainMatch<T>(domain: string, map: Map<string, T>): T | undefined {
  if (!domain) return undefined;
  const exact = map.get(domain);
  if (exact !== undefined) return exact;
  let bestKey: string | null = null;
  let bestValue: T | undefined;
  for (const [key, value] of map) {
    if (domainMatchesKey(domain, key)) {
      if (bestKey === null || key.length > bestKey.length) {
        bestKey = key;
        bestValue = value;
      }
    }
  }
  return bestValue;
}

function roleToTag(role: string | undefined | null): string | null {
  if (role === "brand") return "yours";
  if (role === "competitor") return "rival";
  if (role === "diy") return "diy";
  return null;
}

// ---------------------------------------------------------------------------
// args
// ---------------------------------------------------------------------------

function argVal(flag: string, fallback: string): string {
  const i = process.argv.indexOf(flag);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const CATEGORY = argVal("--category", "cloudinary");
const OUT = path.resolve(process.cwd(), argVal("--out", "docs/kordi-snapshot.html"));
const DB_PATH = path.resolve(process.cwd(), "data", "kordi.db");

const db = new Database(DB_PATH, { readonly: true });

// ---------------------------------------------------------------------------
// pull everything
// ---------------------------------------------------------------------------

const categoryRow = db
  .prepare(`SELECT slug, brand, brand_domain FROM categories WHERE slug = ?`)
  .get(CATEGORY) as { slug: string; brand: string; brand_domain: string } | undefined;

if (!categoryRow) {
  console.error(`No category "${CATEGORY}" in ${DB_PATH}`);
  process.exit(1);
}

function readCache<T>(key: string): T | null {
  const row = db
    .prepare(`SELECT value_json FROM metrics_cache WHERE category = ? AND key = ?`)
    .get(CATEGORY, key) as { value_json: string } | undefined;
  return row ? (JSON.parse(row.value_json) as T) : null;
}

const overview = readCache<any>("overview");
const visibility = readCache<any[]>("visibility") ?? [];
const visibilityByVertical = readCache<any[]>("visibility_by_vertical") ?? [];
const visibilityByQuestion = readCache<any[]>("visibility_by_question") ?? [];
const sourcesMetrics = readCache<any[]>("sources") ?? [];
const tagSummary = readCache<any[]>("tag_summary") ?? [];
const pagesMetrics = readCache<any[]>("pages") ?? [];
const searchesMetrics = readCache<any[]>("searches") ?? [];
const agentsMetrics = readCache<any[]>("agents") ?? [];
const computedAtRow = db
  .prepare(`SELECT computed_at FROM metrics_cache WHERE category = ? AND key = 'overview'`)
  .get(CATEGORY) as { computed_at: string } | undefined;
const computedAt = computedAtRow?.computed_at ?? null;

const verticals = db
  .prepare(
    `SELECT slug, name, audience, headline_question FROM verticals WHERE category = ? ORDER BY name`
  )
  .all(CATEGORY) as { slug: string; name: string; audience: string | null; headline_question: string | null }[];

const questions = db
  .prepare(
    `SELECT id, vertical, intent, phrasing_a, phrasing_b, phrasing_c
     FROM questions WHERE category = ? ORDER BY vertical, id`
  )
  .all(CATEGORY) as {
  id: string;
  vertical: string;
  intent: string | null;
  phrasing_a: string | null;
  phrasing_b: string | null;
  phrasing_c: string | null;
}[];

const entityRowsRaw = db
  .prepare(`SELECT id, category, name, role, domains_json, aliases_json FROM entities WHERE category = ? ORDER BY name`)
  .all(CATEGORY) as { id: string; category: string; name: string; role: string; domains_json: string; aliases_json: string }[];

const entities = entityRowsRaw.map((r) => ({
  id: r.id,
  name: r.name,
  role: r.role,
  domains: JSON.parse(r.domains_json) as string[],
  aliases: JSON.parse(r.aliases_json) as string[],
}));

const brandEntityId = entities.find((e) => e.role === "brand")?.id ?? null;

const fixesRaw = db
  .prepare(
    `SELECT id, rank, title, action, why, model_urls_json, uplift_estimate, surface_tag
     FROM fixes WHERE category = ? ORDER BY rank ASC`
  )
  .all(CATEGORY) as {
  id: number;
  rank: number;
  title: string;
  action: string;
  why: string | null;
  model_urls_json: string;
  uplift_estimate: string | null;
  surface_tag: string | null;
}[];

const fixes = fixesRaw.map((f) => ({
  ...f,
  model_urls: JSON.parse(f.model_urls_json || "[]") as { url: string; note?: string }[],
}));

// domain tag resolver (entity domains take precedence over domain_tags rows)
const domainTagRows = db
  .prepare(`SELECT domain, tag, label, entity_id FROM domain_tags WHERE category = ?`)
  .all(CATEGORY) as { domain: string; tag: string; label: string | null; entity_id: string | null }[];
const domainTagMap = new Map(domainTagRows.map((r) => [r.domain, r]));
const entityByDomain = new Map<string, (typeof entities)[number]>();
for (const e of entities) {
  for (const d of e.domains) {
    entityByDomain.set(d.replace(/^www\./i, "").toLowerCase(), e);
  }
}
function resolveTag(domain: string | null): string {
  if (!domain) return resolveSourceTag(null, null, domain);
  const matchedEntity = findDomainMatch(domain, entityByDomain);
  const tagRow = findDomainMatch(domain, domainTagMap);
  return resolveSourceTag(matchedEntity?.role, tagRow?.tag, domain);
}
function resolveLabel(domain: string | null): string | null {
  if (!domain) return null;
  const tagRow = findDomainMatch(domain, domainTagMap);
  return tagRow?.label ?? null;
}

// sessions (with full mentions + sources, tags resolved) - this backs the
// sessions list, session detail, prompts drill-down, entity drill-down, and
// the pages view's client-side aggregation.
const sessionRows = db
  .prepare(
    `SELECT session_id, category, vertical, question_id, phrasing_id, agent, model,
            prompt, asked_at, answer_summary, plan_text, runner
     FROM sessions WHERE category = ? ORDER BY question_id, phrasing_id`
  )
  .all(CATEGORY) as {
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
}[];

const questionIntentById = new Map(questions.map((q) => [q.id, q.intent]));

const mentionsBySession = new Map<string, any[]>();
{
  const rows = db
    .prepare(
      `SELECT session_id, entity_id, raw_name, position, framing, reason, install_snippet
       FROM mentions WHERE session_id IN (SELECT session_id FROM sessions WHERE category = ?)
       ORDER BY session_id, position ASC`
    )
    .all(CATEGORY) as {
    session_id: string;
    entity_id: string | null;
    raw_name: string;
    position: number;
    framing: string;
    reason: string | null;
    install_snippet: string | null;
  }[];
  for (const r of rows) {
    if (!mentionsBySession.has(r.session_id)) mentionsBySession.set(r.session_id, []);
    mentionsBySession.get(r.session_id)!.push({
      entity_id: r.entity_id,
      raw_name: r.raw_name,
      position: r.position,
      framing: r.framing,
      reason: r.reason,
      install_snippet: r.install_snippet,
      is_brand: !!brandEntityId && r.entity_id === brandEntityId,
    });
  }
}

const sourcesBySession = new Map<string, any[]>();
{
  const rows = db
    .prepare(
      `SELECT session_id, seq, kind, url, domain, path, query, title, used_for, cited_in_answer
       FROM sources WHERE session_id IN (SELECT session_id FROM sessions WHERE category = ?)
       ORDER BY session_id, seq ASC`
    )
    .all(CATEGORY) as {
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
  }[];
  for (const r of rows) {
    if (!sourcesBySession.has(r.session_id)) sourcesBySession.set(r.session_id, []);
    sourcesBySession.get(r.session_id)!.push({
      seq: r.seq,
      kind: r.kind,
      url: r.url,
      domain: r.domain,
      path: r.path,
      query: r.query,
      title: r.title,
      used_for: r.used_for,
      cited_in_answer: !!r.cited_in_answer,
      tag: r.domain ? resolveTag(r.domain) : null,
      label: r.domain ? resolveLabel(r.domain) : null,
    });
  }
}

const sessions = sessionRows.map((s) => ({
  session_id: s.session_id,
  category: s.category,
  vertical: s.vertical,
  question_id: s.question_id,
  phrasing_id: s.phrasing_id,
  agent: s.agent,
  model: s.model,
  prompt: s.prompt,
  asked_at: s.asked_at,
  answer_summary: s.answer_summary,
  plan_text: s.plan_text,
  runner: s.runner,
  question_intent: questionIntentById.get(s.question_id) ?? null,
  mentions: mentionsBySession.get(s.session_id) ?? [],
  sources: sourcesBySession.get(s.session_id) ?? [],
}));

// ---------------------------------------------------------------------------
// assemble the payload
// ---------------------------------------------------------------------------

const payload = {
  generated_at: new Date().toISOString(),
  category: categoryRow,
  brand_entity_id: brandEntityId,
  overview,
  visibility,
  visibility_by_vertical: visibilityByVertical,
  visibility_by_question: visibilityByQuestion,
  sources_metrics: sourcesMetrics,
  tag_summary: tagSummary,
  pages_metrics: pagesMetrics,
  searches_metrics: searchesMetrics,
  agents_metrics: agentsMetrics,
  computed_at: computedAt,
  verticals,
  questions,
  entities,
  fixes,
  sessions,
};

// Escape "</" so a literal "</script>" inside embedded data (e.g. an
// install snippet like `<script src="...cloudinary.com/...">` in a
// session's mentions) can't prematurely close the surrounding <script> tag.
const jsonStr = JSON.stringify(payload).replace(/<\//g, "<\\/");
console.log(
  `Payload: ${(jsonStr.length / 1024).toFixed(0)} KB, ${sessions.length} sessions, ${entities.length} entities.`
);

// ---------------------------------------------------------------------------
// render
// ---------------------------------------------------------------------------

const cssPath = path.join(path.dirname(new URL(import.meta.url).pathname), "snapshot.css.html");
const jsPath = path.join(path.dirname(new URL(import.meta.url).pathname), "snapshot.app.js");

const css = fs.readFileSync(cssPath, "utf-8");
const appJs = fs.readFileSync(jsPath, "utf-8");

const html = `<title>Kordi</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap">
<style>
${css}
</style>
<div id="app"></div>
<script type="application/json" id="kordi-data">${jsonStr}</script>
<script>
${appJs}
</script>
`;

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, html, "utf-8");

const bytes = Buffer.byteLength(html, "utf-8");
console.log(`Wrote ${OUT} (${(bytes / 1024 / 1024).toFixed(2)} MB)`);
if (bytes > 6 * 1024 * 1024) {
  console.error("WARNING: exceeds 6 MB budget");
  process.exit(1);
}
