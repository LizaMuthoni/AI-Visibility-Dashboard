#!/usr/bin/env tsx
// Executes every pending "on-demand retest" request (see
// requestFixRerun() in lib/supabase.ts and the "Request on-demand rerun"
// button in components/FixDetailPanel.tsx's Track tab).
//
// This is a local/CI-run CLI, not a button the hosted Cloudflare Worker can
// trigger itself: a real rerun means invoking runner/run.ts's Claude Agent
// SDK session against live buyer questions, which needs ANTHROPIC_API_KEY,
// a Node runtime, and several minutes per question - none of which a
// stateless Worker request can do. Run it manually, or wire it into your
// own cron/CI with the same .env.local this repo's other scripts use:
//
//   tsx --env-file=.env.local scripts/retest-runner.ts
//
// For each pending request this:
//   1. looks up the fix's linked_question_ids (computed at sync time by
//      matching the fix's cited sources against the sessions that read
//      them - see computeFixLinkage in lib/supabase.ts)
//   2. reruns ONLY those questions via runner/run.ts --questions
//   3. re-ingests + re-syncs + re-aggregates just that category, producing
//      a fresh metrics_snapshots row
//   4. calls compareFixRetest() to report improved/no_change/regressed
//      against the baseline captured when the retest was started
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

if (fs.existsSync(path.join(process.cwd(), ".env.local"))) {
  const envContent = fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf-8");
  envContent.split("\n").forEach((line) => {
    const [key, ...rest] = line.split("=");
    if (key && key.trim() && !key.startsWith("#")) process.env[key.trim()] = rest.join("=").trim();
  });
}

function run(command: string, args: string[]) {
  console.log(`  $ ${command} ${args.join(" ")}`);
  execFileSync(command, args, { stdio: "inherit" });
}

/** Reuse the latest measured run's settings (model, phrasings, repeats) so a
 *  retest is comparable with what the category is normally measured with,
 *  instead of silently falling back to the runner defaults. */
async function latestRunFlags(
  supabase: { from: (table: string) => any },
  category: string
): Promise<string[]> {
  const { data } = await supabase
    .from("runs")
    .select("run_id, config_json")
    .eq("category", category)
    .eq("is_legacy", false)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) {
    console.log("  no non-legacy run recorded for this category; using runner defaults");
    return [];
  }
  let config: { model?: unknown; phrasings?: unknown; repeats?: unknown } = {};
  try {
    config = JSON.parse(data.config_json as string);
  } catch {
    return [];
  }
  const flags: string[] = [];
  if (typeof config.model === "string") flags.push("--model", config.model);
  if (Array.isArray(config.phrasings) && config.phrasings.length) flags.push("--phrasings", config.phrasings.join(","));
  if (Number.isInteger(config.repeats)) flags.push("--repeats", String(config.repeats));
  console.log(`  reusing settings from run ${data.run_id}: ${flags.join(" ") || "(none recorded)"}`);
  return flags;
}

async function main() {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error("ANTHROPIC_API_KEY is required - set it in .env.local or the environment.");
    process.exit(1);
  }

  const { listPendingRerunRequests, compareFixRetest, supabase } = await import("../lib/supabase");
  const pending = await listPendingRerunRequests();
  if (pending.length === 0) {
    console.log("No pending on-demand retests.");
    return;
  }

  for (const retest of pending) {
    console.log(`\nFix "${retest.fix_title}" (${retest.category}) - retest #${retest.id}`);

    const { data: fixRow, error } = await supabase
      .from("fixes")
      .select("linked_question_ids_json")
      .eq("category", retest.category)
      .eq("title", retest.fix_title)
      .maybeSingle();
    if (error) {
      console.warn(`  skipping: failed to load fix linkage (${error.message})`);
      continue;
    }
    const questionIds: string[] = JSON.parse((fixRow?.linked_question_ids_json as string) || "[]");
    if (questionIds.length === 0) {
      console.warn(
        "  skipping: no linked questions found for this fix - its cited sources don't match any known session yet, so there's nothing specific to rerun."
      );
      continue;
    }

    try {
      run("npx", ["tsx", "runner/run.ts", "--category", retest.category, "--questions", questionIds.join(","), ...(await latestRunFlags(supabase, retest.category))]);
      run("npx", ["tsx", "scripts/ingest.ts", "--category", retest.category]);
      run("npx", ["tsx", "scripts/aggregate.ts", "--category", retest.category]);
      await compareFixRetest(retest.id);
      console.log(`  done - retest #${retest.id} compared.`);
    } catch (err) {
      console.error(`  failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
