// npm run ingest -- --category cloudinary
//
// Loads categories/<slug>.json (categories/entities/verticals/questions) and
// every data/sessions/<slug>/*.json (validated against docs/session-schema.json's
// required keys) into data/kordi.db.
//
// Idempotent: categories/entities/verticals/questions are INSERT OR REPLACE'd
// by their natural key, and for every session we delete its existing
// mentions/sources rows before re-inserting them, so re-running ingest on the
// same files is a no-op change-wise.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { db, ensureSchema } from "../lib/db";
import { findDomainMatch } from "../lib/domains";
import { deriveFixId, isFixId } from "../lib/fixId";
import { sha256 } from "../lib/runs";
import {
  CategoryConfig,
  CategoryDomainTag,
  CategoryQuestion,
  DomainTagName,
  KordiSession,
  SessionRun,
} from "../lib/types";
import { sessionContext, validateSession } from "../lib/sessionValidation";

// Load .env.local if it exists (for Supabase credentials)
if (fs.existsSync(path.join(process.cwd(), ".env.local"))) {
  const envContent = fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf-8");
  envContent.split("\n").forEach((line) => {
    const [key, ...rest] = line.split("=");
    if (key && key.trim() && !key.startsWith("#")) {
      process.env[key.trim()] = rest.join("=").trim();
    }
  });
}

/** Turns an entity name into a stable id ("Bunny.net" -> "bunny-net"). */
function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Reads a question's phrasing, accepting either the flat or nested shape. */
function questionPhrasing(q: CategoryQuestion, key: "a" | "b" | "c"): string | null {
  const flatKey = `phrasing_${key}` as "phrasing_a" | "phrasing_b" | "phrasing_c";
  return q[flatKey] ?? q.phrasings?.[key] ?? null;
}

/** Normalizes domain_tags/domain_hints, which may be an array of tag objects
 *  or a flat {domain: tag} map, into a single array. */
function normalizeDomainTags(
  value: CategoryDomainTag[] | Record<string, DomainTagName> | undefined
): CategoryDomainTag[] {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  return Object.entries(value).map(([domain, tag]) => ({ domain, tag }));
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

function normalizeDomain(rawUrl: string, kind: string): string | null {
  if (kind === "search") return "search";
  try {
    const u = new URL(rawUrl);
    return u.hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    // Not a real URL (e.g. "search: some query" without a URL shape) - best effort.
    return null;
  }
}

function urlPath(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    return u.pathname + u.search;
  } catch {
    return null;
  }
}

/** Escapes a string for use inside a \b...\b word-boundary regex. */
function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface EntityRow {
  id: string;
  name: string;
  domains: string[];
  aliases: string[];
}

function buildEntityMatcher(entities: EntityRow[]) {
  // Longest alias first so e.g. "Cloudinary AI" beats "Cloudinary" when both
  // are configured as aliases of different entities.
  const candidates: { entityId: string; alias: string }[] = [];
  for (const e of entities) {
    const names = [e.name, ...e.aliases];
    for (const alias of names) {
      if (alias && alias.trim()) {
        candidates.push({ entityId: e.id, alias: alias.trim() });
      }
    }
  }
  candidates.sort((a, b) => b.alias.length - a.alias.length);

  const domainToEntity = new Map<string, string>();
  for (const e of entities) {
    for (const d of e.domains) {
      domainToEntity.set(d.replace(/^www\./i, "").toLowerCase(), e.id);
    }
  }

  return function match(rawName: string): string | null {
    const needle = rawName.trim();
    if (!needle) return null;
    const lowerNeedle = needle.toLowerCase();

    // 1. exact case-insensitive match on name/alias
    for (const c of candidates) {
      if (c.alias.toLowerCase() === lowerNeedle) return c.entityId;
    }

    // 2. raw name contains an alias as a whole word (case-insensitive)
    for (const c of candidates) {
      const re = new RegExp(`\\b${escapeRegExp(c.alias)}\\b`, "i");
      if (re.test(needle)) return c.entityId;
    }

    // 3. raw name looks like a domain / contains a known domain
    for (const [domain, entityId] of domainToEntity) {
      if (lowerNeedle.includes(domain)) return entityId;
    }

    return null;
  };
}

export interface IngestResult {
  ingested: number;
  skipped: number;
  /** Session files left out, with every reason - see lib/sessionValidation.ts. */
  rejected: { file: string; errors: string[] }[];
}

export function ingestCategory(slug: string): IngestResult {
  const categoryPath = path.join(process.cwd(), "categories", `${slug}.json`);
  if (!fs.existsSync(categoryPath)) {
    throw new Error(
      `No category config found at categories/${slug}.json. Create it before ingesting sessions for "${slug}".`
    );
  }

  let config: CategoryConfig;
  try {
    config = JSON.parse(fs.readFileSync(categoryPath, "utf-8"));
  } catch (err) {
    throw new Error(
      `categories/${slug}.json is not valid JSON: ${(err as Error).message}`
    );
  }

  for (const key of ["slug", "brand", "brand_domain", "entities", "verticals", "questions"]) {
    if (!(key in config)) {
      throw new Error(`categories/${slug}.json is missing required key "${key}"`);
    }
  }

  if (config.slug !== slug) {
    throw new Error(
      `categories/${slug}.json has slug "${config.slug}", expected "${slug}"`
    );
  }

  console.log(`Ingesting category "${slug}"...`);

  const insertCategory = db.prepare(
    `INSERT OR REPLACE INTO categories (slug, brand, brand_domain, config_json)
     VALUES (@slug, @brand, @brand_domain, @config_json)`
  );
  insertCategory.run({
    slug: config.slug,
    brand: config.brand,
    brand_domain: config.brand_domain,
    config_json: JSON.stringify(config),
  });

  const insertEntity = db.prepare(
    `INSERT OR REPLACE INTO entities (id, category, name, role, domains_json, aliases_json)
     VALUES (@id, @category, @name, @role, @domains_json, @aliases_json)`
  );
  const entityRows: EntityRow[] = [];
  for (const e of config.entities) {
    const id = e.id ?? slugify(e.name);
    const domains = e.domains ?? [];
    const aliases = e.aliases ?? [];
    insertEntity.run({
      id,
      category: slug,
      name: e.name,
      role: e.role,
      domains_json: JSON.stringify(domains),
      aliases_json: JSON.stringify(aliases),
    });
    entityRows.push({ id, name: e.name, domains, aliases });
  }
  console.log(`  ${config.entities.length} entities`);

  const insertVertical = db.prepare(
    `INSERT OR REPLACE INTO verticals (category, slug, name, audience, headline_question)
     VALUES (@category, @slug, @name, @audience, @headline_question)`
  );
  for (const v of config.verticals) {
    insertVertical.run({
      category: slug,
      slug: v.slug,
      name: v.name,
      audience: v.audience ?? null,
      headline_question: v.headline_question ?? null,
    });
  }
  console.log(`  ${config.verticals.length} verticals`);

  const insertQuestion = db.prepare(
    `INSERT OR REPLACE INTO questions (id, category, vertical, intent, phrasing_a, phrasing_b, phrasing_c)
     VALUES (@id, @category, @vertical, @intent, @phrasing_a, @phrasing_b, @phrasing_c)`
  );
  for (const q of config.questions) {
    insertQuestion.run({
      id: q.id,
      category: slug,
      vertical: q.vertical,
      intent: q.intent ?? null,
      phrasing_a: questionPhrasing(q, "a"),
      phrasing_b: questionPhrasing(q, "b"),
      phrasing_c: questionPhrasing(q, "c"),
    });
  }
  console.log(`  ${config.questions.length} questions`);

  const domainToEntityId = new Map<string, string>();
  for (const e of config.entities) {
    const id = e.id ?? slugify(e.name);
    for (const d of e.domains ?? []) {
      domainToEntityId.set(d.replace(/^www\./i, "").toLowerCase(), id);
    }
  }

  const domainTags = [
    ...normalizeDomainTags(config.domain_tags),
    ...normalizeDomainTags(config.domain_hints),
  ];

  const insertDomainTag = db.prepare(
    `INSERT OR REPLACE INTO domain_tags (category, domain, tag, label, entity_id)
     VALUES (@category, @domain, @tag, @label, @entity_id)`
  );
  for (const dt of domainTags) {
    const domain = dt.domain.replace(/^www\./i, "").toLowerCase();
    insertDomainTag.run({
      category: slug,
      domain,
      tag: dt.tag,
      label: dt.label ?? null,
      entity_id: dt.entity_id ?? findDomainMatch(domain, domainToEntityId) ?? null,
    });
  }
  console.log(`  ${domainTags.length} domain tags`);

  // ---- fixes ---------------------------------------------------------------
  // Optional data/fixes/<slug>.json - a prioritized action list authored by
  // hand (or generated) alongside the category. Re-loaded wholesale on every
  // ingest since fixes aren't derived from session data.

  const fixesPath = path.join(process.cwd(), "data", "fixes", `${slug}.json`);
  const deleteFixes = db.prepare(`DELETE FROM fixes WHERE category = ?`);
  deleteFixes.run(slug);
  if (fs.existsSync(fixesPath)) {
    let fixes: Array<{
      id?: string;
      rank: number;
      title: string;
      action: string;
      why?: string;
      model_urls?: unknown[];
      uplift_estimate?: string;
      surface_tag?: string;
    }>;
    try {
      fixes = JSON.parse(fs.readFileSync(fixesPath, "utf-8"));
    } catch (err) {
      console.warn(`  skipping data/fixes/${slug}.json: invalid JSON (${(err as Error).message})`);
      fixes = [];
    }
    const insertFix = db.prepare(
      `INSERT INTO fixes (category, rank, title, action, why, model_urls_json, uplift_estimate, surface_tag)
       VALUES (@category, @rank, @title, @action, @why, @model_urls_json, @uplift_estimate, @surface_tag)`
    );
    for (const f of fixes) {
      if (!isFixId(f.id)) {
        console.warn(`  fix "${f.title}" has no pinned id in data/fixes/${slug}.json; using ${deriveFixId(slug, f.title)}, which changes if the title is edited - add it as "id" to keep it stable`);
      }
      insertFix.run({
        category: slug,
        rank: f.rank,
        title: f.title,
        action: f.action,
        why: f.why ?? null,
        model_urls_json: JSON.stringify(f.model_urls ?? []),
        uplift_estimate: f.uplift_estimate ?? null,
        surface_tag: f.surface_tag ?? null,
      });
    }
    console.log(`  ${fixes.length} fixes`);
  }

  const matchEntity = buildEntityMatcher(entityRows);

  // ---- sessions ----------------------------------------------------------

  const sessionsDir = path.join(process.cwd(), "data", "sessions", slug);
  if (!fs.existsSync(sessionsDir)) {
    console.log(`  no data/sessions/${slug}/ directory - loading run manifests only`);
  }

  const files = fs.existsSync(sessionsDir)
    ? fs.readdirSync(sessionsDir).filter((f) => f.endsWith(".json")).sort()
    : [];

  const insertRun = db.prepare(
    `INSERT INTO runs
       (run_id, category, started_at, finished_at, runner, git_sha, category_hash,
        config_hash, config_json, task_set, question_ids_json, control_set,
        control_question_ids_json, is_legacy)
     VALUES
       (@run_id, @category, @started_at, @finished_at, @runner, @git_sha, @category_hash,
        @config_hash, @config_json, @task_set, @question_ids_json, @control_set,
        @control_question_ids_json, @is_legacy)
     ON CONFLICT(run_id) DO UPDATE SET
       finished_at = excluded.finished_at,
       git_sha = excluded.git_sha,
       category_hash = excluded.category_hash,
       config_hash = excluded.config_hash,
       config_json = excluded.config_json,
       task_set = excluded.task_set,
       question_ids_json = excluded.question_ids_json,
       control_set = excluded.control_set,
       control_question_ids_json = excluded.control_question_ids_json,
       is_legacy = excluded.is_legacy`
  );
  const runsDir = path.join(process.cwd(), "data", "runs", slug);
  if (fs.existsSync(runsDir)) {
    for (const runFile of fs.readdirSync(runsDir).filter((file) => file.endsWith(".json")).sort()) {
      try {
        const run = JSON.parse(fs.readFileSync(path.join(runsDir, runFile), "utf-8")) as SessionRun;
        if (run.category !== slug) continue;
        insertRun.run({
          run_id: run.run_id,
          category: slug,
          started_at: run.started_at,
          finished_at: run.finished_at,
          runner: run.runner,
          git_sha: run.git_sha,
          category_hash: run.category_hash,
          config_hash: run.config_hash,
          config_json: run.config_json,
          task_set: run.task_set,
          question_ids_json: JSON.stringify(run.question_ids ?? []),
          control_set: run.control_set,
          control_question_ids_json: JSON.stringify(run.control_question_ids ?? []),
          is_legacy: run.is_legacy ? 1 : 0,
        });
      } catch (err) {
        console.warn(`  skipping run manifest ${runFile}: ${(err as Error).message}`);
      }
    }
  }

  const insertSession = db.prepare(
    `INSERT OR REPLACE INTO sessions
       (session_id, category, vertical, question_id, phrasing_id, agent, model,
        prompt, asked_at, answer_summary, plan_text, runner, run_id, repeat_index,
        config_hash, config_json, raw_json)
     VALUES
       (@session_id, @category, @vertical, @question_id, @phrasing_id, @agent, @model,
        @prompt, @asked_at, @answer_summary, @plan_text, @runner, @run_id, @repeat_index,
        @config_hash, @config_json, @raw_json)`
  );
  const deleteMentions = db.prepare(`DELETE FROM mentions WHERE session_id = ?`);
  const deleteSources = db.prepare(`DELETE FROM sources WHERE session_id = ?`);
  const insertMention = db.prepare(
    `INSERT INTO mentions (session_id, entity_id, raw_name, position, framing, reason, install_snippet)
     VALUES (@session_id, @entity_id, @raw_name, @position, @framing, @reason, @install_snippet)`
  );
  const insertSource = db.prepare(
    `INSERT INTO sources (session_id, seq, kind, url, domain, path, query, title, used_for, cited_in_answer)
     VALUES (@session_id, @seq, @kind, @url, @domain, @path, @query, @title, @used_for, @cited_in_answer)`
  );

  let ingested = 0;
  let skipped = 0;

  const ingestOne = db.transaction((session: KordiSession) => {
    if (session.run_id && !db.prepare(`SELECT 1 FROM runs WHERE run_id = ?`).get(session.run_id)) {
      throw new Error(`run ${session.run_id} is missing its data/runs manifest`);
    }
    if (!session.run_id) {
      const legacyRunId = `legacy-${slug}`;
      const categoryHash = fs.readFileSync(categoryPath);
      insertRun.run({
        run_id: legacyRunId,
        category: slug,
        started_at: session.asked_at,
        finished_at: session.asked_at,
        runner: "synthetic-demo",
        git_sha: null,
        category_hash: sha256(categoryHash),
        config_hash: "legacy",
        config_json: JSON.stringify({ legacy: true }),
        task_set: null,
        question_ids_json: "[]",
        control_set: null,
        control_question_ids_json: "[]",
        is_legacy: 1,
      });
      session.run_id = legacyRunId;
      session.repeat_index = 1;
    }

    insertSession.run({
      session_id: session.session_id,
      category: session.category,
      vertical: session.vertical,
      question_id: session.question_id,
      phrasing_id: session.phrasing_id,
      agent: session.agent,
      model: session.model,
      prompt: session.prompt,
      asked_at: session.asked_at,
      answer_summary: session.answer_summary,
      plan_text: session.plan_text ?? null,
      runner: session.runner,
      run_id: session.run_id,
      repeat_index: session.repeat_index ?? 1,
      config_hash: session.config_hash ?? null,
      config_json: session.config ? JSON.stringify(session.config) : null,
      raw_json: JSON.stringify(session),
    });

    deleteMentions.run(session.session_id);
    for (const v of session.vendors) {
      const entityId = matchEntity(v.name);
      insertMention.run({
        session_id: session.session_id,
        entity_id: entityId,
        raw_name: v.name,
        position: v.position,
        framing: v.framing,
        reason: v.reason ?? null,
        install_snippet: v.install_snippet ?? null,
      });
    }

    deleteSources.run(session.session_id);
    session.sources.forEach((s, idx) => {
      const domain = normalizeDomain(s.url, s.kind);
      insertSource.run({
        session_id: session.session_id,
        seq: idx,
        kind: s.kind,
        url: s.url,
        domain,
        path: s.kind === "fetch" ? urlPath(s.url) : null,
        query: s.query ?? null,
        title: s.title ?? null,
        used_for: s.used_for ?? null,
        cited_in_answer: s.cited_in_answer ? 1 : 0,
      });
    });
  });

  const context = sessionContext(config);
  const rejected: IngestResult["rejected"] = [];
  for (const file of files) {
    const full = path.join(sessionsDir, file);
    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(full, "utf-8"));
    } catch (err) {
      rejected.push({ file, errors: [`invalid JSON (${(err as Error).message})`] });
      console.warn(`  skipping ${file}: invalid JSON (${(err as Error).message})`);
      skipped++;
      continue;
    }

    const errors = validateSession(raw, context, file);
    if (errors.length > 0) {
      rejected.push({ file, errors });
      console.warn(`  skipping ${file}:\n${errors.map((e) => `    - ${e}`).join("\n")}`);
      skipped++;
      continue;
    }
    const session = raw as KordiSession;

    ingestOne(session);
    ingested++;
  }

  console.log(`  ${ingested} sessions ingested, ${skipped} skipped`);
  return { ingested, skipped, rejected };
}

function main() {
  ensureSchema();
  const args = parseArgs(process.argv.slice(2));
  const category = args.category;
  if (!category) {
    console.error("Usage: npm run ingest -- --category <slug> [--strict]");
    process.exit(1);
  }
  const result = ingestCategory(category);
  // --strict: a rejected session file fails the run (nothing is synced).
  if (args.strict && result.rejected.length > 0) {
    console.error(`  ${result.rejected.length} session file(s) failed validation; fix them or run without --strict.`);
    process.exit(1);
  }

  import("../lib/syncRawData").then(({ syncCategoryRawDataToSupabase }) =>
    syncCategoryRawDataToSupabase(category)
      .then((r) => {
        if (r.synced) console.log(`  synced raw data to Supabase`);
        else console.warn(`  skipped Supabase sync: ${r.reason}`);
      })
      .catch((err) => console.warn(`  Supabase sync failed: ${(err as Error).message}`))
  );
}

const isMainModule =
  !!process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMainModule) {
  main();
}
