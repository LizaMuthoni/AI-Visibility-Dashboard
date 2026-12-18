import { compareRunMetrics, type RunMetrics } from "./run-metrics";
import { supabase } from "./supabase";

export interface RunListItem {
  run_id: string;
  category: string;
  started_at: string;
  finished_at: string | null;
  runner: string;
  git_sha: string | null;
  category_hash: string;
  config_hash: string;
  config: Record<string, unknown>;
  task_set: string | null;
  question_ids: string[];
  control_set: string | null;
  control_question_ids: string[];
  is_legacy: boolean;
  metrics: RunMetrics | null;
}

interface RunRow {
  run_id: string;
  category: string;
  started_at: string;
  finished_at: string | null;
  runner: string;
  git_sha: string | null;
  category_hash: string;
  config_hash: string;
  config_json: string;
  task_set: string | null;
  question_ids_json: string;
  control_set: string | null;
  control_question_ids_json: string;
  is_legacy: boolean;
}

function parseArray(value: string): string[] {
  try {
    return JSON.parse(value) as string[];
  } catch {
    return [];
  }
}

function parseObject(value: string): Record<string, unknown> {
  try {
    return JSON.parse(value) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** The Sessions picker only needs its label and ID. Keep full run
 * configurations server-side for an explicitly requested comparison. */
export interface RunChoice {
  run_id: string;
  started_at: string;
  model: string;
}

export async function getRunChoices(category: string): Promise<RunChoice[]> {
  const { data, error } = await supabase.from("runs")
    .select("run_id, started_at, runner, config_json")
    .eq("category", category).order("started_at", { ascending: false });
  if (error) throw new Error(`Failed to load runs for ${category}: ${error.message}`);
  return (data ?? []).map((row) => ({
    run_id: row.run_id,
    started_at: row.started_at,
    model: String(parseObject(row.config_json).model ?? row.runner),
  }));
}

export async function getCategoryRuns(category: string, includeMetrics = true): Promise<RunListItem[]> {
  const { data: rows, error } = await supabase
    .from("runs")
    .select("run_id, category, started_at, finished_at, runner, git_sha, category_hash, config_hash, config_json, task_set, question_ids_json, control_set, control_question_ids_json, is_legacy")
    .eq("category", category)
    .order("started_at", { ascending: false });
  if (error) throw new Error(`Failed to load runs for ${category}: ${error.message}`);
  const runRows = (rows ?? []) as RunRow[];
  if (runRows.length === 0) return [];

  const metricsByKey = new Map<string, RunMetrics>();
  if (includeMetrics) {
    const metricKeys = runRows.map((run) => `run:${run.run_id}`);
    const { data: metricRows, error: metricError } = await supabase
      .from("metrics_cache")
      .select("key, value_json")
      .eq("category", category)
      .in("key", metricKeys);
    if (metricError) throw new Error(`Failed to load run metrics for ${category}: ${metricError.message}`);
    for (const row of metricRows ?? []) {
      metricsByKey.set(row.key as string, JSON.parse(row.value_json as string) as RunMetrics);
    }
  }

  return runRows.map((run) => ({
    run_id: run.run_id,
    category: run.category,
    started_at: run.started_at,
    finished_at: run.finished_at,
    runner: run.runner,
    git_sha: run.git_sha,
    category_hash: run.category_hash,
    config_hash: run.config_hash,
    config: parseObject(run.config_json),
    task_set: run.task_set,
    question_ids: parseArray(run.question_ids_json),
    control_set: run.control_set,
    control_question_ids: parseArray(run.control_question_ids_json),
    is_legacy: run.is_legacy,
    metrics: metricsByKey.get(`run:${run.run_id}`) ?? null,
  }));
}

export async function compareCategoryRuns(category: string, baselineId: string, comparedId: string) {
  const runs = await getCategoryRuns(category);
  const baseline = runs.find((run) => run.run_id === baselineId);
  const compared = runs.find((run) => run.run_id === comparedId);
  if (!baseline || !compared) throw new Error("Both runs must exist in the requested category.");
  if (!baseline.metrics || !compared.metrics) throw new Error("Run metrics are not available yet; aggregate the category first.");
  return {
    category,
    baseline,
    compared,
    comparison: compareRunMetrics(baseline.metrics, compared.metrics, baseline.config, compared.config),
  };
}