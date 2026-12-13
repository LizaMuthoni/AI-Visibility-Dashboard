// Loads and saves client prompt edits (JA-09), and gives runs and ingest the
// category config with those edits laid over categories/<slug>.json. Without
// Supabase (a local run with no env) or before the migration, there are no
// edits and everything reads the file as before.
import fs from "node:fs";
import path from "node:path";
import { getEnv } from "./env";
import { applyPromptOverrides, overridesFingerprint, toConfigQuestion, type ConfigQuestion, type PromptOverride } from "./promptOverrides";

function supabaseConfigured(): boolean {
  return !!getEnv("SUPABASE_URL") && !!getEnv("SUPABASE_SERVICE_ROLE_KEY");
}

export async function loadPromptOverrides(category: string): Promise<PromptOverride[]> {
  if (!supabaseConfigured()) return [];
  const { supabase } = await import("./supabase");
  const { data, error } = await supabase.from("prompt_overrides").select("*").eq("category", category);
  if (error) {
    console.warn(`  prompt edits not loaded for ${category} (${error.message}); using categories/${category}.json as it is`);
    return [];
  }
  return (data ?? []) as PromptOverride[];
}

export async function savePromptOverride(category: string, o: Omit<PromptOverride, "updated_at">): Promise<void> {
  const { supabase } = await import("./supabase");
  const { error } = await supabase.from("prompt_overrides").upsert({ ...o, category, updated_at: new Date().toISOString() }, { onConflict: "category,question_id" });
  if (error) throw new Error(/prompt_overrides/.test(error.message) ? "Editing prompts needs the latest database migration to be applied." : error.message);
}

/** categories/<slug>.json with the client's edits applied to its questions.
 *  includeOff: false for runs (skip prompts that are off), true for ingest.
 *  fingerprint goes into the run's category hash, so a run records which
 *  prompt list it used. */
export async function loadCategoryWithEdits<T extends { questions: ConfigQuestion[] }>(
  slug: string,
  opts: { includeOff: boolean }
): Promise<{ config: T; overrides: PromptOverride[]; fingerprint: string }> {
  const categoryPath = path.join(process.cwd(), "categories", `${slug}.json`);
  if (!fs.existsSync(categoryPath)) throw new Error(`No category config at categories/${slug}.json`);
  const config = JSON.parse(fs.readFileSync(categoryPath, "utf-8")) as T;
  const overrides = await loadPromptOverrides(slug);
  if (overrides.length > 0) {
    // An edit changes the wording, not the task, so a prompt keeps the file's
    // task checks (J-09); prompts the client added have none.
    const checks = new Map(config.questions.map((q) => [q.id, (q as { task_checks?: unknown }).task_checks]));
    config.questions = applyPromptOverrides(config.questions, overrides, opts)
      .map(toConfigQuestion)
      .map((q) => (checks.get(q.id) ? { ...q, task_checks: checks.get(q.id) } : q));
  }
  return { config, overrides, fingerprint: overridesFingerprint(overrides) };
}
