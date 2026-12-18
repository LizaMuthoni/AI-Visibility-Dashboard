/** Session file validation (T-18). scripts/ingest.ts runs every file in
 *  data/sessions/<slug>/ through validateSession before loading it, and the
 *  unit tests run it over every committed file, so a malformed session is
 *  rejected with every problem listed instead of quietly skewing metrics.
 *
 *  Follows docs/session-schema.json, plus checks the schema can't express:
 *  the question and vertical must exist in the category file and agree with
 *  each other, and the file must be named after its session_id. The agent
 *  field isn't limited to the schema's list because the AI models study
 *  tagged sessions with model ids from lib/agents.ts. */
import type { CategoryConfig, RunnerName } from "./types";
import { getProfile } from "./stackProfiles";

// Every RunnerName in lib/types.ts (keep the two in step; satisfies catches a
// misspelt name).
const RUNNERS: string[] = ["agent-sdk", "openai-sdk", "codex-cli", "gemini-cli", "cursor", "cowork-subagent", "synthetic-demo", "sandbox"] satisfies RunnerName[];
const FRAMINGS = ["recommended", "alternative", "mentioned", "negative"];
const SOURCE_KINDS = ["search", "fetch"];
const PHRASINGS = ["a", "b", "c"];

const REQUIRED_STRINGS = [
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
  "runner",
] as const;

/** What a session is checked against: the category it was filed under. */
export interface SessionContext {
  slug: string;
  /** question id -> vertical slug */
  questions: Map<string, string>;
  verticals: Set<string>;
}

export function sessionContext(config: Pick<CategoryConfig, "slug" | "questions" | "verticals">): SessionContext {
  return {
    slug: config.slug,
    questions: new Map(config.questions.map((q) => [q.id, q.vertical])),
    verticals: new Set(config.verticals.map((v) => v.slug)),
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function optionalText(record: Record<string, unknown>, key: string, where: string, errors: string[]) {
  if (record[key] !== undefined && record[key] !== null && typeof record[key] !== "string") {
    errors.push(`${where}${key} must be a string.`);
  }
}

/** Returns every problem with a session, or an empty list when it is valid.
 *  `fileName`, when given, must be "<session_id>.json". */
export function validateSession(raw: unknown, context: SessionContext, fileName?: string): string[] {
  if (!isObject(raw)) return ["The file must contain a JSON object."];
  const errors: string[] = [];
  const s = raw;

  for (const key of REQUIRED_STRINGS) {
    if (!isText(s[key])) errors.push(`${key} is missing or empty.`);
  }

  if (isText(s.session_id) && fileName && fileName !== `${s.session_id}.json`) {
    errors.push(`The file is named ${fileName} but its session_id is "${s.session_id}".`);
  }
  if (isText(s.category) && s.category !== context.slug) {
    errors.push(`category is "${s.category}" but the file is in data/sessions/${context.slug}/.`);
  }
  if (isText(s.question_id) && !context.questions.has(s.question_id)) {
    errors.push(`question_id "${s.question_id}" isn't a question in categories/${context.slug}.json.`);
  }
  if (isText(s.vertical)) {
    if (!context.verticals.has(s.vertical)) {
      errors.push(`vertical "${s.vertical}" isn't a vertical in categories/${context.slug}.json.`);
    } else if (isText(s.question_id) && context.questions.has(s.question_id) && context.questions.get(s.question_id) !== s.vertical) {
      errors.push(`question "${s.question_id}" belongs to vertical "${context.questions.get(s.question_id)}", not "${s.vertical}".`);
    }
  }
  if (isText(s.phrasing_id) && !PHRASINGS.includes(s.phrasing_id)) errors.push(`phrasing_id must be a, b or c, not "${s.phrasing_id}".`);
  if (isText(s.asked_at) && Number.isNaN(Date.parse(s.asked_at))) errors.push(`asked_at "${s.asked_at}" isn't a valid date.`);
  if (isText(s.runner) && !RUNNERS.includes(s.runner)) errors.push(`runner "${s.runner}" must be one of ${RUNNERS.join(", ")}.`);

  if (s.run_id !== undefined && s.run_id !== null && !isText(s.run_id)) errors.push("run_id must be a non-empty string.");
  if (s.repeat_index !== undefined && s.repeat_index !== null && !(Number.isInteger(s.repeat_index) && (s.repeat_index as number) >= 1)) {
    errors.push("repeat_index must be a whole number of 1 or more.");
  }
  if (s.config !== undefined && s.config !== null && !isObject(s.config)) errors.push("config must be an object.");
  optionalText(s, "plan_text", "", errors);
  if (s.stack_profile !== undefined && s.stack_profile !== null && !(isText(s.stack_profile) && getProfile(s.stack_profile))) {
    errors.push(`stack_profile "${String(s.stack_profile)}" isn't a profile in lib/stackProfiles.ts.`);
  }

  if (!Array.isArray(s.vendors)) {
    errors.push("vendors must be an array.");
  } else {
    const positions = new Set<number>();
    s.vendors.forEach((v, i) => {
      const where = `vendors[${i}] `;
      if (!isObject(v)) {
        errors.push(`${where}must be an object.`);
        return;
      }
      if (!isText(v.name)) errors.push(`${where}name is missing or empty.`);
      if (!(Number.isInteger(v.position) && (v.position as number) >= 1)) {
        errors.push(`${where}position must be a whole number of 1 or more.`);
      } else if (positions.has(v.position as number)) {
        errors.push(`${where}repeats position ${v.position}.`);
      } else {
        positions.add(v.position as number);
      }
      if (!FRAMINGS.includes(v.framing as string)) errors.push(`${where}framing must be one of ${FRAMINGS.join(", ")}.`);
      optionalText(v, "reason", where, errors);
      optionalText(v, "install_snippet", where, errors);
    });
  }

  if (!Array.isArray(s.sources)) {
    errors.push("sources must be an array.");
  } else {
    s.sources.forEach((src, i) => {
      const where = `sources[${i}] `;
      if (!isObject(src)) {
        errors.push(`${where}must be an object.`);
        return;
      }
      if (!isText(src.url)) errors.push(`${where}url is missing or empty.`);
      if (!SOURCE_KINDS.includes(src.kind as string)) errors.push(`${where}kind must be search or fetch.`);
      if (src.cited_in_answer !== undefined && typeof src.cited_in_answer !== "boolean") {
        errors.push(`${where}cited_in_answer must be true or false.`);
      }
      for (const key of ["query", "title", "used_for", "fetch_error", "content_type"]) optionalText(src, key, where, errors);
    });
  }

  return errors;
}
