/** Docs and quick-start A/B experiments (T-08): give a coding agent the same
 *  task with different versions of a brand's docs, score the plan it writes,
 *  and report whether any version did measurably better than the docs live
 *  today.
 *
 *  Pure functions only - the OpenRouter experiment runner (since retired) produced the sessions and
 *  scripts/experiment-report.ts loads them, calls scoreSession and
 *  compareVariants, and writes the report. Experiments live in
 *  experiments/<id>/experiment.json with docs versions alongside. */
import { MIN_MATERIAL_CHANGE, samplingMargin } from "./fixRetest";

/** The standard test tasks every docs experiment draws from. */
export const TASK_KINDS = ["install", "auth", "core_action", "advanced_flow", "migration"] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

/** The docs versions an experiment can compare. "current" serves the live
 *  page unchanged and is the control every other version is measured against. */
export const VARIANT_KINDS = [
  "current",
  "overview",
  "runnable_quickstart",
  "workflow_quickstart",
  "code_examples",
  "agent_instructions",
  "structured_docs",
] as const;
export type VariantKind = (typeof VARIANT_KINDS)[number];

export const VARIANT_LABELS: Record<VariantKind, string> = {
  current: "Current docs",
  overview: "Overview page",
  runnable_quickstart: "Runnable quick start",
  workflow_quickstart: "Workflow-linked quick start",
  code_examples: "Code examples",
  agent_instructions: "Agent-oriented instructions",
  structured_docs: "Structured docs (Microsoft Learn style)",
};

export const TASK_LABELS: Record<TaskKind, string> = {
  install: "Install",
  auth: "Authenticate",
  core_action: "Core action",
  advanced_flow: "Advanced flow",
  migration: "Migration",
};

export interface ExperimentCheck {
  id: string;
  label: string;
  /** Case-insensitive regular expression the plan must match to pass. */
  pattern: string;
}

export interface ExperimentTask {
  id: string;
  kind: TaskKind;
  /** What the developer types, worded as a real request. */
  prompt: string;
  checks: ExperimentCheck[];
}

export interface ExperimentVariant {
  id: string;
  kind: VariantKind;
  /** Markdown served in place of every target page, relative to the
   *  experiment folder. */
  file?: string;
  /** Markdown served for particular target pages, keyed by target URL, for
   *  docs spread over several pages. Takes precedence over `file`. A
   *  "current" variant with neither fetches the live pages; with them, it
   *  serves a frozen snapshot of today's docs, which keeps the control the
   *  same for the whole run. */
  pages?: Record<string, string>;
}

/** Every docs file a variant serves, relative to the experiment folder. */
export function variantFiles(variant: ExperimentVariant): string[] {
  return [...(variant.file ? [variant.file] : []), ...Object.values(variant.pages ?? {})];
}

/** The docs file a variant serves for a fetched target URL, or null to fetch
 *  the live page. */
export function variantFileFor(variant: ExperimentVariant, url: string): string | null {
  for (const [target, file] of Object.entries(variant.pages ?? {})) {
    if (isTargetUrl(url, [target])) return file;
  }
  return variant.file ?? null;
}

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface Experiment {
  id: string;
  category: string;
  hypothesis: string;
  /** The brand's docs pages a variant replaces. A fetched URL matches when it
   *  starts with one of these, ignoring "www." and a trailing slash. */
  target_urls: string[];
  /** Returned for every search in every variant, so all variants start from
   *  the same research and only the docs differ. */
  search_results: SearchResult[];
  tasks: ExperimentTask[];
  variants: ExperimentVariant[];
}

/** Checks an experiment file, returning every problem found rather than the
 *  first, so a broken file can be fixed in one pass. */
export function validateExperiment(raw: unknown): { experiment: Experiment | null; errors: string[] } {
  const errors: string[] = [];
  const e = raw as Partial<Experiment> | null;
  if (!e || typeof e !== "object") return { experiment: null, errors: ["The experiment file must be a JSON object."] };
  for (const key of ["id", "category", "hypothesis"] as const) {
    if (typeof e[key] !== "string" || !e[key]) errors.push(`"${key}" must be a non-empty string.`);
  }
  if (!Array.isArray(e.target_urls) || e.target_urls.length === 0) errors.push(`"target_urls" must list at least one docs page.`);
  if (!Array.isArray(e.search_results)) errors.push(`"search_results" must be an array.`);

  const tasks = Array.isArray(e.tasks) ? e.tasks : [];
  if (tasks.length === 0) errors.push(`"tasks" must list at least one task.`);
  const taskIds = new Set<string>();
  for (const task of tasks) {
    const where = `Task "${task?.id ?? "?"}"`;
    if (!task?.id) errors.push("Every task needs an id.");
    else if (taskIds.has(task.id)) errors.push(`${where} is listed twice.`);
    taskIds.add(task?.id);
    if (!(TASK_KINDS as readonly string[]).includes(task?.kind)) errors.push(`${where} has unknown kind "${task?.kind}".`);
    if (!task?.prompt) errors.push(`${where} needs a prompt.`);
    if (!Array.isArray(task?.checks) || task.checks.length === 0) errors.push(`${where} needs at least one check.`);
    for (const check of task?.checks ?? []) {
      try {
        new RegExp(check.pattern, "i");
      } catch {
        errors.push(`${where} check "${check.id}" has an invalid pattern.`);
      }
      if (!check.id || !check.label) errors.push(`${where} has a check without an id or label.`);
    }
  }

  const variants = Array.isArray(e.variants) ? e.variants : [];
  const variantIds = new Set<string>();
  for (const variant of variants) {
    const where = `Variant "${variant?.id ?? "?"}"`;
    if (!variant?.id) errors.push("Every variant needs an id.");
    else if (variantIds.has(variant.id)) errors.push(`${where} is listed twice.`);
    variantIds.add(variant?.id);
    if (!(VARIANT_KINDS as readonly string[]).includes(variant?.kind)) errors.push(`${where} has unknown kind "${variant?.kind}".`);
    else if (variant.kind !== "current" && variantFiles(variant).length === 0) errors.push(`${where} needs a file with the docs to serve.`);
    for (const target of Object.keys(variant?.pages ?? {})) {
      if (!(e.target_urls ?? []).some((t) => isTargetUrl(target, [t]))) errors.push(`${where} has a page for ${target}, which isn't a target URL.`);
    }
  }
  if (variants.filter((v) => v?.kind === "current").length !== 1) {
    errors.push(`"variants" must include exactly one "current" variant to compare against.`);
  }
  if (variants.length < 2) errors.push(`"variants" must include at least one docs version besides "current".`);

  return { experiment: errors.length === 0 ? (e as Experiment) : null, errors };
}

// The markdown copy many docs sites serve at <page>.md counts as the page
// itself, so an agent can't reach today's docs around a variant that way.
function normalizeUrl(url: string): string {
  return url
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "")
    .replace(/\.md$/, "");
}

/** Pages handed to the agent are cut to this many characters. */
export const PAGE_CHAR_LIMIT = 20000;

// Inline tags sit inside words and code (syntax highlighting wraps single
// tokens in spans), so they are removed without leaving a space.
const INLINE_TAGS = /<\/?(span|code|a|em|strong|b|i|u|mark|kbd|var|samp|sup|sub|abbr)(\s[^>]*)?>/gi;

/** Reduces an HTML page to readable text: keeps only <main> when the page
 *  has one (docs sites put long menus before the content), drops scripts,
 *  styles and markup, keeps line breaks at block boundaries, and caps the
 *  length. */
export function htmlToText(html: string): string {
  const main = html.match(/<main[\s>][\s\S]*<\/main>/i)?.[0] ?? html;
  return main
    .replace(/<(script|style|noscript|svg|nav|footer|aside)[\s>][\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|li|h[1-6]|pre|tr|section|article)>|<br\s*\/?>/gi, "\n")
    .replace(INLINE_TAGS, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, PAGE_CHAR_LIMIT);
}

/** True when a fetched URL is one of the docs pages the variant replaces. */
export function isTargetUrl(url: string, targets: string[]): boolean {
  const fetched = normalizeUrl(url);
  return targets.some((target) => {
    const t = normalizeUrl(target);
    return fetched === t || fetched.startsWith(`${t}/`);
  });
}

/** One experiment session as the runner writes it. */
export interface ExperimentSession {
  session_id: string;
  experiment_id: string;
  variant_id: string;
  task_id: string;
  repeat_index: number;
  agent: string;
  model: string;
  asked_at: string;
  plan_text: string;
  /** Every page opened, in order, and whether the variant was served for it. */
  fetches: { url: string; served_variant: boolean; error?: string }[];
  searches: string[];
  /** Whether the agent opened a target page at all - if it didn't, the docs
   *  version never reached it and the session says nothing about the docs. */
  exposed: boolean;
  /** Set when the agent loop failed; the session is excluded from scoring. */
  error?: string;
}

export interface SessionScore {
  session_id: string;
  variant_id: string;
  task_id: string;
  exposed: boolean;
  passed: string[];
  failed: string[];
  /** All of the task's checks passed. */
  success: boolean;
  n_fetches: number;
}

export function scoreSession(session: ExperimentSession, task: ExperimentTask): SessionScore {
  const passed: string[] = [];
  const failed: string[] = [];
  for (const check of task.checks) {
    (new RegExp(check.pattern, "i").test(session.plan_text) ? passed : failed).push(check.id);
  }
  return {
    session_id: session.session_id,
    variant_id: session.variant_id,
    task_id: session.task_id,
    exposed: session.exposed,
    passed,
    failed,
    success: failed.length === 0,
    n_fetches: session.fetches.length,
  };
}

export interface VariantSummary {
  variant_id: string;
  kind: VariantKind;
  n_sessions: number;
  n_exposed: number;
  n_success: number;
  success_rate: number;
  /** Share of all checks passed across sessions - shows partial progress
   *  when few sessions pass every check. */
  check_rate: number;
  mean_fetches: number;
  by_task: { task_id: string; n_sessions: number; n_success: number; success_rate: number }[];
  by_check: { task_id: string; check_id: string; label: string; pass_rate: number }[];
}

export type VariantVerdict = "better" | "no_difference" | "worse" | "too_few_sessions";

export interface VariantComparison {
  variant_id: string;
  control_id: string;
  delta: number;
  threshold: number;
  verdict: VariantVerdict;
  reason: string;
}

export interface ExperimentReport {
  experiment_id: string;
  category: string;
  hypothesis: string;
  generated_at: string;
  /** "exposed" counts only sessions where the agent opened a target page. */
  population: "all" | "exposed";
  n_failed_sessions: number;
  variants: VariantSummary[];
  comparisons: VariantComparison[];
  notes: string[];
}

/** Fewer sessions than this per variant can't support any verdict. */
export const MIN_SESSIONS_PER_VARIANT = 5;

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function points(value: number): string {
  const p = value * 100;
  return `${p >= 0 ? "+" : ""}${p.toFixed(1)} pts`;
}

export function summarizeVariant(variant: ExperimentVariant, scores: SessionScore[], tasks: ExperimentTask[]): VariantSummary {
  const own = scores.filter((s) => s.variant_id === variant.id);
  const n = own.length;
  const checks = own.reduce((sum, s) => sum + s.passed.length + s.failed.length, 0);
  return {
    variant_id: variant.id,
    kind: variant.kind,
    n_sessions: n,
    n_exposed: own.filter((s) => s.exposed).length,
    n_success: own.filter((s) => s.success).length,
    success_rate: n > 0 ? own.filter((s) => s.success).length / n : 0,
    check_rate: checks > 0 ? own.reduce((sum, s) => sum + s.passed.length, 0) / checks : 0,
    mean_fetches: n > 0 ? own.reduce((sum, s) => sum + s.n_fetches, 0) / n : 0,
    by_task: tasks.map((task) => {
      const rows = own.filter((s) => s.task_id === task.id);
      const ok = rows.filter((s) => s.success).length;
      return { task_id: task.id, n_sessions: rows.length, n_success: ok, success_rate: rows.length > 0 ? ok / rows.length : 0 };
    }),
    by_check: tasks.flatMap((task) =>
      task.checks.map((check) => {
        const rows = own.filter((s) => s.task_id === task.id);
        const ok = rows.filter((s) => s.passed.includes(check.id)).length;
        return { task_id: task.id, check_id: check.id, label: check.label, pass_rate: rows.length > 0 ? ok / rows.length : 0 };
      })
    ),
  };
}

/** Compares a docs version's success rate with the control's. A difference
 *  only counts when it clears both MIN_MATERIAL_CHANGE and the two-proportion
 *  sampling margin used for retests. Because variants are assigned at random
 *  within one run, with identical search results and cached pages, a
 *  difference that clears the margin can be put down to the docs. */
export function compareToControl(variant: VariantSummary, control: VariantSummary): VariantComparison {
  const base = { variant_id: variant.variant_id, control_id: control.variant_id };
  if (variant.n_sessions < MIN_SESSIONS_PER_VARIANT || control.n_sessions < MIN_SESSIONS_PER_VARIANT) {
    return {
      ...base,
      delta: variant.success_rate - control.success_rate,
      threshold: 1,
      verdict: "too_few_sessions",
      reason: `Needs at least ${MIN_SESSIONS_PER_VARIANT} scored sessions on each side (has ${variant.n_sessions} and ${control.n_sessions}).`,
    };
  }
  const delta = variant.success_rate - control.success_rate;
  const threshold = Math.max(
    MIN_MATERIAL_CHANGE,
    samplingMargin(control.n_success, control.n_sessions, variant.n_success, variant.n_sessions)
  );
  const verdict: VariantVerdict = delta > threshold ? "better" : delta < -threshold ? "worse" : "no_difference";
  const movement = `Tasks fully solved: ${pct(control.success_rate)} with current docs, ${pct(variant.success_rate)} with this version (${points(delta)})`;
  const noise = points(threshold).replace("+", "±");
  return {
    ...base,
    delta,
    threshold,
    verdict,
    reason:
      verdict === "no_difference"
        ? `${movement}. That's within the ${noise} noise for this many sessions.`
        : `${movement}, beyond the ${noise} noise for this many sessions.`,
  };
}

export function buildReport(
  experiment: Experiment,
  sessions: ExperimentSession[],
  population: "all" | "exposed" = "all",
  generatedAt = new Date().toISOString()
): ExperimentReport {
  const tasks = new Map(experiment.tasks.map((t) => [t.id, t]));
  const failed = sessions.filter((s) => s.error);
  const scored = sessions
    .filter((s) => !s.error && tasks.has(s.task_id))
    .map((s) => scoreSession(s, tasks.get(s.task_id)!))
    .filter((s) => population === "all" || s.exposed);

  const variants = experiment.variants.map((v) => summarizeVariant(v, scored, experiment.tasks));
  const control = variants.find((v) => v.kind === "current")!;
  const comparisons = variants.filter((v) => v !== control).map((v) => compareToControl(v, control));

  const notes: string[] = [];
  if (failed.length > 0) notes.push(`${failed.length} session(s) failed to run and are left out.`);
  for (const v of variants) {
    if (v.kind !== "current" && v.n_sessions > 0 && v.n_exposed < v.n_sessions) {
      notes.push(
        `${v.variant_id}: the agent opened the docs page in ${v.n_exposed} of ${v.n_sessions} sessions; the rest never saw this version.`
      );
    }
  }
  notes.push("Scores come from checks on the written plan; nothing was installed or run.");

  return {
    experiment_id: experiment.id,
    category: experiment.category,
    hypothesis: experiment.hypothesis,
    generated_at: generatedAt,
    population,
    n_failed_sessions: failed.length,
    variants,
    comparisons,
    notes,
  };
}
