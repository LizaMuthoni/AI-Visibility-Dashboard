// Shared types for the Kordi data pipeline.
//
// `KordiSession` mirrors docs/session-schema.json exactly - that file is the
// contract; keep this in sync with it by hand (there's no codegen step yet).
//
// `CategoryConfig` is Kordi's own contract for categories/<slug>.json, the
// seed file scripts/ingest.ts reads to populate categories/entities/
// verticals/questions before it loads session JSON.

export type AgentName =
  // Legacy runs from before every study went through OpenRouter. Existing
  // sessions keep these ids; no new ones are produced.
  | "claude-code"
  | "codex"
  // Real coding-agent products (see lib/agents.ts CODING_AGENT_REGISTRY).
  | "claude-code-sdk"
  | "codex-cli"
  | "gemini-cli"
  | "cursor"
  // Tracked models (see lib/agents.ts AGENT_REGISTRY), from the retired OpenRouter study.
  | "deepseek-v4-flash"
  | "gpt-5.4-nano"
  | "gpt-5.4-mini"
  | "gpt-5.6-luna"
  | "sonar"
  | "gpt-5.6-terra"
  | "claude-haiku-4.5"
  | "grok-4.3";


export type VendorFraming = "recommended" | "alternative" | "mentioned" | "negative";

export interface SessionVendor {
  name: string;
  position: number;
  framing: VendorFraming;
  reason?: string;
  install_snippet?: string;
}

export type SourceKind = "search" | "fetch";

export interface SessionSource {
  url: string;
  kind: SourceKind;
  query?: string;
  title?: string;
  used_for?: string;
  cited_in_answer?: boolean;
  /** Why the search or page could not be read; the agent saw an error note instead. */
  fetch_error?: string;
  /** For a fetch: the media type the server sent (e.g. text/markdown), where the runner records it. */
  content_type?: string;
}

export type RunnerName = "agent-sdk" | "openai-sdk" | "codex-cli" | "gemini-cli" | "cursor" | "cowork-subagent" | "synthetic-demo" | "sandbox";

export interface SessionRunConfig {
  agent: AgentName;
  model: string;
  provider: string;
  runner: RunnerName;
  runner_version: string | null;
  allowed_tools: string[];
  prompt_doc_hash: string;
  effective_prompt_hash: string;
  temperature: null;
  temperature_note: string;
  seed: null;
  seed_note: string;
  sampling_settings: Record<string, unknown>;
  [key: string]: unknown;
}

export interface SessionRun {
  run_id: string;
  category: string;
  started_at: string;
  finished_at: string | null;
  runner: RunnerName;
  git_sha: string | null;
  category_hash: string;
  config_hash: string;
  config_json: string;
  task_set: string | null;
  question_ids: string[];
  control_set: string | null;
  control_question_ids: string[];
  is_legacy?: boolean;
  metrics_json?: string | null;
}

export interface KordiSession {
  session_id: string;
  run_id?: string;
  repeat_index?: number;
  config_hash?: string;
  config?: SessionRunConfig;
  category: string;
  vertical: string;
  question_id: string;
  phrasing_id: string;
  agent: AgentName;
  model: string;
  prompt: string;
  asked_at: string;
  answer_summary: string;
  plan_text?: string;
  vendors: SessionVendor[];
  sources: SessionSource[];
  runner: RunnerName;
  recommended_vendor?: string | null;
  recommended_vendor_evidence?: string | null;
  installed?: boolean | null;
  installed_evidence?: string | null;
  configured_correctly?: boolean | null;
  configured_correctly_evidence?: string | null;
  task_completed?: boolean | null;
  task_completed_evidence?: string | null;
  /** Stack profile id (lib/stackProfiles.ts) the session ran under; absent = no profile, the baseline. */
  stack_profile?: string | null;
  /** What the agent did in the install sandbox (J-09, runner "sandbox" only). */
  install_trace?: InstallTrace;
}

/** The record of a sandbox session (runner/run-install.ts, lib/installCheck.ts). */
export interface InstallTrace {
  /** Every shell command the agent ran, in order, with its exit code. */
  commands: { command: string; exit_code: number; ms: number }[];
  /** Commands that failed, with the end of their output: the errors the agent hit. */
  errors: { command: string; output: string }[];
  /** Packages added, tracked or not ("name" for npm, "name (PyPI)" for Python). */
  added: string[];
  /** Added to the environment but not saved to a manifest. */
  unsaved: string[];
  /** The installed vendor's packages. */
  vendor_packages: string[];
  built_itself: boolean;
  /** The build, typecheck or compile run after the agent finished. */
  check: { command: string; ok: boolean; output: string } | null;
  duration_ms: number;
  timed_out: boolean;
}

export const REQUIRED_SESSION_KEYS: (keyof KordiSession)[] = [
  "session_id",
  "category",
  "vertical",
  "question_id",
  "phrasing_id",
  "agent",
  "model",
  "prompt",
  "asked_at",
  "answer_summary",
  "vendors",
  "sources",
  "runner",
];

// ---------------------------------------------------------------------------
// categories/<slug>.json - Kordi's seed-data contract
// ---------------------------------------------------------------------------

export type EntityRole = "brand" | "competitor";

export interface CategoryEntity {
  /** Optional - ingest derives a stable slug id from `name` when omitted. */
  id?: string;
  name: string;
  role: EntityRole;
  domains?: string[];
  aliases?: string[];
}

export interface CategoryVertical {
  slug: string;
  name: string;
  audience?: string;
  headline_question?: string;
}

/**
 * Questions may spell out phrasings either as a flat phrasing_a/b/c triple,
 * or as a nested `{a, b, c}` object - ingest reads either shape.
 */
export interface CategoryQuestion {
  id: string;
  vertical: string;
  intent?: string;
  phrasing_a?: string;
  phrasing_b?: string;
  phrasing_c?: string;
  phrasings?: { a?: string; b?: string; c?: string };
  /** J-09: what a finished build must contain, checked in sandbox sessions. */
  task_checks?: TaskCheck[];
}

/** One part of a prompt's task, found in the project's code by a
 *  case-insensitive pattern. Patterns name the capability, not a vendor, so
 *  any product (or the agent's own code) can pass. */
export interface TaskCheck {
  id: string;
  /** What the check looks for, in plain words. */
  label: string;
  pattern: string;
}

export type DomainTagName = "yours" | "rival" | "unclassified" | string;

export interface CategoryDomainTag {
  domain: string;
  tag: DomainTagName;
  label?: string;
  entity_id?: string;
}

export interface CategoryConfig {
  slug: string;
  brand: string;
  brand_domain: string;
  entities: CategoryEntity[];
  verticals: CategoryVertical[];
  questions: CategoryQuestion[];
  task_sets?: Record<string, string[]>;
  /** Either shape is accepted: an array of tag objects, or a flat {domain: tag} map. */
  domain_tags?: CategoryDomainTag[] | Record<string, DomainTagName>;
  domain_hints?: CategoryDomainTag[] | Record<string, DomainTagName>;
  /** Marks seeded/demo categories vs real, paying clients - defaults to true
   *  (demo) when absent, so only real clients need to set this explicitly. */
  is_demo?: boolean;
  /** Anything else in the file is preserved verbatim in categories.config_json. */
  [key: string]: unknown;
}
