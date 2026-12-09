/** Client prompt edits (JA-09): a client can edit a prompt's phrasings, turn a
 *  prompt off, or add their own, from the Prompts page. The prompts a study
 *  starts with live in categories/<slug>.json; edits are stored per category
 *  in prompt_overrides and laid over that file wherever prompts are read:
 *  - runs (runner/*.ts) use the edited list and skip prompts that are off;
 *  - ingest keeps prompts that are off, so their past sessions still count,
 *    and knows added ones, so their new sessions are accepted;
 *  - the Prompts page shows the edited list straight away.
 *
 *  Pure functions only - lib/promptOverridesServer.ts loads and saves. */

export const PROMPT_PHRASINGS = ["a", "b", "c"] as const;
export type PromptPhrasing = (typeof PROMPT_PHRASINGS)[number];

/** A prompt as categories/<slug>.json holds it (flat or nested phrasings). */
export interface ConfigQuestion {
  id: string;
  vertical: string;
  intent?: string | null;
  phrasing_a?: string | null;
  phrasing_b?: string | null;
  phrasing_c?: string | null;
  phrasings?: Partial<Record<PromptPhrasing, string>>;
}

export interface PromptOverride {
  question_id: string;
  /** "edit" changes a prompt from the file; "add" is one the client wrote. */
  kind: "edit" | "add";
  vertical: string | null;
  intent: string | null;
  phrasing_a: string | null;
  phrasing_b: string | null;
  phrasing_c: string | null;
  disabled: boolean;
  updated_by: string | null;
  updated_at: string;
}

export type PromptStatus = "original" | "edited" | "added" | "off";

export interface EffectivePrompt {
  id: string;
  vertical: string;
  intent: string | null;
  phrasing_a: string | null;
  phrasing_b: string | null;
  phrasing_c: string | null;
  status: PromptStatus;
}

function phrasing(q: ConfigQuestion, key: PromptPhrasing): string | null {
  return ({ a: q.phrasing_a, b: q.phrasing_b, c: q.phrasing_c }[key] ?? q.phrasings?.[key] ?? null) || null;
}

/** The file's prompts with the client's edits laid over them, in file order,
 *  added prompts last. includeOff keeps prompts that are off (ingest, page);
 *  runs leave them out. */
export function applyPromptOverrides(questions: ConfigQuestion[], overrides: PromptOverride[], opts: { includeOff: boolean }): EffectivePrompt[] {
  const byId = new Map(overrides.map((o) => [o.question_id, o]));
  const out: EffectivePrompt[] = questions.map((q) => {
    const o = byId.get(q.id);
    const base: EffectivePrompt = {
      id: q.id,
      vertical: q.vertical,
      intent: q.intent ?? null,
      phrasing_a: phrasing(q, "a"),
      phrasing_b: phrasing(q, "b"),
      phrasing_c: phrasing(q, "c"),
      status: "original",
    };
    if (!o) return base;
    // An added prompt already ingested into the questions table: still the client's own.
    if (o.kind === "add") {
      return {
        ...base,
        intent: o.intent ?? base.intent,
        phrasing_a: o.phrasing_a,
        phrasing_b: o.phrasing_b,
        phrasing_c: o.phrasing_c,
        status: o.disabled ? "off" : "added",
      };
    }
    // Saved phrasings mean the client edited it, even once ingest has copied
    // the new text into the questions table the page reads as its base.
    const edited = PROMPT_PHRASINGS.some((k) => o[`phrasing_${k}`] !== null);
    return {
      ...base,
      intent: o.intent ?? base.intent,
      phrasing_a: o.phrasing_a ?? base.phrasing_a,
      phrasing_b: o.phrasing_b ?? base.phrasing_b,
      phrasing_c: o.phrasing_c ?? base.phrasing_c,
      status: o.disabled ? "off" : edited ? "edited" : "original",
    };
  });
  const fileIds = new Set(questions.map((q) => q.id));
  for (const o of overrides) {
    if (o.kind !== "add" || fileIds.has(o.question_id) || !o.vertical) continue;
    out.push({
      id: o.question_id,
      vertical: o.vertical,
      intent: o.intent,
      phrasing_a: o.phrasing_a,
      phrasing_b: o.phrasing_b,
      phrasing_c: o.phrasing_c,
      status: o.disabled ? "off" : "added",
    });
  }
  return opts.includeOff ? out : out.filter((p) => p.status !== "off");
}

/** The shape the runners and ingest read (nested phrasings). */
export function toConfigQuestion(p: EffectivePrompt): ConfigQuestion {
  const phrasings: Partial<Record<PromptPhrasing, string>> = {};
  for (const k of PROMPT_PHRASINGS) {
    const text = p[`phrasing_${k}`];
    if (text) phrasings[k] = text;
  }
  return { id: p.id, vertical: p.vertical, intent: p.intent, phrasings };
}

/** An id for a new prompt in a vertical: "<vertical>-custom-01", the next free number. */
export function newPromptId(vertical: string, existingIds: string[]): string {
  const prefix = `${vertical}-custom-`;
  const used = new Set(existingIds);
  for (let n = 1; ; n++) {
    const id = `${prefix}${String(n).padStart(2, "0")}`;
    if (!used.has(id)) return id;
  }
}

export const MIN_PHRASING = 10;
export const MAX_PHRASING = 400;

/** Checks a prompt's phrasings: at least one, each a real build request but not an essay. */
export function phrasingProblem(phrasings: Partial<Record<PromptPhrasing, string | null>>): string | null {
  const texts = PROMPT_PHRASINGS.map((k) => phrasings[k]?.trim() ?? "").filter(Boolean);
  if (texts.length === 0) return "Write at least one phrasing.";
  if (texts.some((t) => t.length < MIN_PHRASING)) return `Each phrasing needs at least ${MIN_PHRASING} characters.`;
  if (texts.some((t) => t.length > MAX_PHRASING)) return `Keep each phrasing under ${MAX_PHRASING} characters.`;
  return null;
}

/** A stable fingerprint of the edits, so a run records which prompt list it used. */
export function overridesFingerprint(overrides: PromptOverride[]): string {
  return JSON.stringify(
    [...overrides]
      .sort((a, b) => a.question_id.localeCompare(b.question_id))
      .map((o) => [o.question_id, o.kind, o.vertical, o.intent, o.phrasing_a, o.phrasing_b, o.phrasing_c, o.disabled])
  );
}
