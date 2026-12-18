// npx tsx scripts/experiment-report.ts --experiment <id> [--run <run_id> | --all-runs] [--exposed-only]
//
// Scores a docs experiment's sessions (made by the retired OpenRouter runner) against the
// task checks, compares every docs version with the current docs, prints the
// result and writes data/experiments/<id>/report.json. With Supabase
// configured, the report is also stored in metrics_cache under
// "experiment:<id>" for the experiment's category, where the Experiments
// page reads it.
//
// By default only the latest run is scored, so a report never mixes sessions
// made with different docs or settings. --all-runs pools every run.

import fs from "node:fs";
import path from "node:path";
import { buildReport, validateExperiment, VARIANT_LABELS, type ExperimentSession } from "../lib/experiments";

function parseArgs(argv: string[]): Record<string, string> {
  const raw: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) continue;
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      raw[argv[i].slice(2)] = next;
      i++;
    } else {
      raw[argv[i].slice(2)] = "true";
    }
  }
  return raw;
}

function readJsonDir<T>(dir: string): T[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf-8")) as T);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.experiment) {
    console.error("Usage: npx tsx scripts/experiment-report.ts --experiment <id> [--run <run_id> | --all-runs] [--exposed-only]");
    process.exit(1);
  }
  const { experiment, errors } = validateExperiment(
    JSON.parse(fs.readFileSync(path.join(process.cwd(), "experiments", args.experiment, "experiment.json"), "utf-8"))
  );
  if (!experiment) throw new Error(`Invalid experiment:\n  - ${errors.join("\n  - ")}`);

  const dataDir = path.join(process.cwd(), "data", "experiments", experiment.id);
  const runs = readJsonDir<{ run_id: string; started_at: string }>(path.join(dataDir, "runs")).sort((a, b) =>
    a.started_at.localeCompare(b.started_at)
  );
  const allSessions = readJsonDir<ExperimentSession & { run_id: string }>(path.join(dataDir, "sessions"));
  const runId = args["all-runs"] ? null : (args.run ?? runs.at(-1)?.run_id ?? null);
  if (!args["all-runs"] && !runId) throw new Error(`No runs found for ${experiment.id}. Experiments have no runner since OpenRouter was retired.`);
  const sessions = runId ? allSessions.filter((s) => s.run_id === runId) : allSessions;
  if (sessions.length === 0) throw new Error(`No sessions found for ${runId ? `run ${runId}` : experiment.id}.`);

  const report = {
    ...buildReport(experiment, sessions, args["exposed-only"] ? "exposed" : "all"),
    run_ids: [...new Set(sessions.map((s) => s.run_id))],
  };
  fs.writeFileSync(path.join(dataDir, "report.json"), JSON.stringify(report, null, 2));

  console.log(`Experiment ${experiment.id} (${sessions.length} sessions, ${report.population} sessions scored)`);
  for (const v of report.variants) {
    console.log(
      `  ${v.variant_id.padEnd(24)} ${VARIANT_LABELS[v.kind].padEnd(28)} solved ${v.n_success}/${v.n_sessions}  checks ${(v.check_rate * 100).toFixed(0)}%  saw docs ${v.n_exposed}/${v.n_sessions}`
    );
  }
  for (const c of report.comparisons) console.log(`  ${c.variant_id}: ${c.verdict} - ${c.reason}`);
  for (const note of report.notes) console.log(`  note: ${note}`);

  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const { syncMetricToSupabase } = await import("../lib/supabase");
    await syncMetricToSupabase(experiment.category, `experiment:${experiment.id}`, report);
    console.log(`Stored in metrics_cache as experiment:${experiment.id} for ${experiment.category}.`);
  } else {
    console.log("Supabase not configured; report written locally only.");
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
