// Part A - P-01 repeatable, measurable runs. Runs execute in branch
// worktrees under tests/e2e/.artifacts/worktrees so the main checkout's
// committed data/sessions is never modified.
//
//   E2E_ENV_FILE=.env.e2e-local node --import tsx --test --test-concurrency=1 tests/e2e/10-p01-runs.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { assertStaging, env, ROOT } from "./lib/env";
import { AppClient } from "./lib/http";
import { recordCreated } from "./lib/cleanup";
import { stagingAdmin } from "./lib/supabaseAdmin";
import {
  anthropicCalls, evidence, headSha, runRunner, sessionEstimate, sessionsForRun, sh, sqlite, tsx, worktree,
} from "./lib/tools";

const CAT = env("E2E_CATEGORY");
const OTHER = env("E2E_OTHER_CATEGORY");
const MODEL = env("E2E_RUNNER_MODEL");
const ALT_MODEL = env("E2E_ALT_RUNNER_MODEL");
const CONTROL_SUBSET = "image-api-01,image-api-02";
const shared: Record<string, any> = {};

function stripTimes(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value, (key, v) => (/computed_at|generated_at/.test(key) ? undefined : v)));
}

function headlineMetrics(dir: string, category: string) {
  const db = sqlite(dir);
  const get = (key: string) => {
    const row = db.prepare(`SELECT value_json FROM metrics_cache WHERE category = ? AND key = ?`).get(category, key) as { value_json: string } | undefined;
    return row ? stripTimes(JSON.parse(row.value_json)) : null;
  };
  const out = { overview: get("overview"), visibility_by_vertical: get("visibility_by_vertical") };
  db.close();
  return out;
}

function counts(dir: string, category: string) {
  const db = sqlite(dir);
  const c = {
    runs: (db.prepare(`SELECT COUNT(*) n FROM runs WHERE category = ?`).get(category) as { n: number }).n,
    legacy_runs: (db.prepare(`SELECT COUNT(*) n FROM runs WHERE category = ? AND is_legacy = 1`).get(category) as { n: number }).n,
    sessions: (db.prepare(`SELECT COUNT(*) n FROM sessions WHERE category = ?`).get(category) as { n: number }).n,
    sessions_without_run: (db.prepare(`SELECT COUNT(*) n FROM sessions WHERE category = ? AND run_id IS NULL`).get(category) as { n: number }).n,
    duplicate_sessions: (db.prepare(`SELECT COUNT(*) n FROM (SELECT session_id FROM sessions WHERE category = ? GROUP BY session_id HAVING COUNT(*) > 1)`).get(category) as { n: number }).n,
  };
  db.close();
  return c;
}

function ingestAndAggregate(dir: string, category: string, withoutSupabase = false) {
  tsx(dir, "scripts/ingest.ts", ["--category", category], { withoutSupabase, label: `ingest ${category}` });
  tsx(dir, "scripts/aggregate.ts", ["--category", category], { withoutSupabase, label: `aggregate ${category}` });
}

test("staging guard", () => assertStaging());

// ---------------------------------------------------------------- A0
test("A0 existing node:test unit tests pass", () => {
  for (const script of ["test:runs", "test:actions"]) {
    const { out } = sh("npm", ["run", "-s", script], { label: `npm ${script}` });
    const fail = Number(out.match(/(?:ℹ|#) fail (\d+)/)?.[1] ?? NaN);
    const pass = Number(out.match(/(?:ℹ|#) pass (\d+)/)?.[1] ?? NaN);
    evidence("A0", { script, pass, fail });
    assert.equal(fail, 0, `${script} failures`);
  }
});

// ---------------------------------------------------------------- A1
test("A1 baseline on main matches this branch; one legacy run plus committed runs; ingest is idempotent", () => {
  const mainDir = worktree("main-baseline", "main", { fresh: true });
  const branchDir = worktree("branch-a1", headSha(), { fresh: true });
  // SQLite only: no Supabase vars, so neither ingest touches the e2e project.
  ingestAndAggregate(mainDir, CAT, true);
  ingestAndAggregate(branchDir, CAT, true);
  const baseline = headlineMetrics(mainDir, CAT);
  const branch = headlineMetrics(branchDir, CAT);
  const first = counts(branchDir, CAT);
  ingestAndAggregate(branchDir, CAT, true);
  const second = counts(branchDir, CAT);
  evidence("A1", {
    main_overview: baseline.overview,
    branch_overview: branch.overview,
    verticals: (branch.visibility_by_vertical as Array<Record<string, unknown>> | null)?.length,
    counts_first_ingest: first,
    counts_second_ingest: second,
  });
  assert.ok(baseline.overview, "main produced an overview metric");
  // Fields main has must match; fields added on this branch (e.g. J-13's
  // built-itself counts, J-10's measured installs) are new, not differences.
  const onMain = (o: Record<string, unknown>) => Object.fromEntries(Object.keys(baseline.overview as Record<string, unknown>).map((k) => [k, o[k]]));
  assert.deepEqual(onMain(branch.overview as Record<string, unknown>), baseline.overview, "overall visibility / first-pick rate differ from main");
  // Scores only: the per-vertical label is display text and may be reworded.
  const scores = (rows: unknown) => (rows as Array<Record<string, unknown>> | null)?.map(({ label: _label, ...rest }) => rest) ?? null;
  assert.deepEqual(scores(branch.visibility_by_vertical), scores(baseline.visibility_by_vertical), "per-vertical scores differ from main");
  assert.equal(first.legacy_runs, 1, "exactly one legacy run for the category");
  // Committed sessions from real runs keep their run ids; only sessions
  // without one go into the legacy run.
  const committedRunIds = new Set(
    fs.readdirSync(path.join(branchDir, "data", "sessions", CAT))
      .filter((f) => f.endsWith(".json"))
      .map((f) => JSON.parse(fs.readFileSync(path.join(branchDir, "data", "sessions", CAT, f), "utf-8")).run_id as string | undefined)
      .filter((id): id is string => !!id)
  );
  assert.equal(first.runs, 1 + committedRunIds.size, "one legacy run plus the committed real runs");
  assert.equal(first.sessions_without_run, 0, "every session linked to a run");
  assert.deepEqual(second, first, "re-ingest changed run/session counts");
  assert.equal(second.duplicate_sessions, 0);
});

// ---------------------------------------------------------------- A2
test("A2 same config twice -> same config_hash, full run identity, n=2 aggregates", async () => {
  const dir = worktree("branch-runs", headSha());
  sessionEstimate("A2 (2 questions x phrasing a x 2 repeats, run twice)", 8);
  const args = ["--questions", CONTROL_SUBSET, "--repeats", "2", "--model", MODEL];
  const r1 = runRunner(dir, CAT, args, "A2 run 1").run;
  const r2 = runRunner(dir, CAT, args, "A2 run 2").run;
  for (const r of [r1, r2]) recordCreated({ kind: "run", id: r.run_id, scenario: "A2", keepAsEvidence: true });
  ingestAndAggregate(dir, CAT);
  Object.assign(shared, { dir, r1, r2 });

  const s1 = sessionsForRun(dir, CAT, r1.run_id);
  const s2 = sessionsForRun(dir, CAT, r2.run_id);
  const repeatIndices = [...new Set([...s1, ...s2].map((s) => s.repeat_index))].sort();
  const client = await AppClient.login("client1", env("E2E_CLIENT1_EMAIL"), env("E2E_CLIENT1_PASSWORD"));
  const runs = await client.get(`/api/runs?category=${CAT}`);
  const m1 = runs.body.runs?.find((r: any) => r.run_id === r1.run_id)?.metrics;
  const db = sqlite(dir);
  const dbRows = db.prepare(`SELECT run_id, repeat_index, config_hash, config_json FROM sessions WHERE run_id IN (?, ?)`).all(r1.run_id, r2.run_id) as any[];
  db.close();
  evidence("A2", {
    run_ids: [r1.run_id, r2.run_id],
    config_hashes: [r1.config_hash, r2.config_hash],
    sessions: [s1.length, s2.length],
    repeat_indices: repeatIndices,
    temperature: [...new Set([...s1, ...s2].map((s) => s.config?.temperature))],
    seed: [...new Set([...s1, ...s2].map((s) => s.config?.seed))],
    per_question: m1?.questions?.map((q: any) => ({ key: q.key, brand_seen: q.brand_seen, first_pick: q.first_pick })),
    llm_models_seen: [...new Set((await anthropicCalls()).filter((c) => c.kind !== "other").map((c) => c.model))],
  });

  assert.equal(r1.config_hash, r2.config_hash, "identical flags must give identical config_hash");
  assert.notEqual(r1.run_id, r2.run_id);
  assert.equal(s1.length, 4);
  assert.equal(s2.length, 4);
  for (const s of [...s1, ...s2]) {
    assert.ok(s.run_id && s.config_hash && s.config, `session ${s.session_id} missing run identity`);
    assert.equal(s.config.temperature, null);
    assert.equal(s.config.seed, null);
    assert.equal(s.config.model, MODEL);
  }
  // Spec asked for 0/1; the implementation and docs/session-schema.json use 1-based repeats.
  assert.deepEqual(repeatIndices, [1, 2], "repeat_index values");
  assert.equal(dbRows.length, 8, "all 8 sessions ingested with run linkage");
  assert.ok(dbRows.every((r) => r.config_hash && r.config_json && r.repeat_index >= 1));
  assert.equal(runs.status, 200);
  assert.ok(m1, "run metrics available through /api/runs");
  for (const q of m1.questions) {
    assert.equal(q.brand_seen.n, 2, `${q.key} brand_seen n`);
    assert.equal(q.first_pick.n, 2, `${q.key} first_pick n`);
    assert.ok(q.first_pick.min <= q.first_pick.mean && q.first_pick.mean <= q.first_pick.max, "spread is min<=mean<=max");
  }
});

// ---------------------------------------------------------------- A3
test("A3a a different --model is listed in the run comparison", async () => {
  const { dir, r1, r2 } = shared;
  sessionEstimate("A3a (2 questions x a x 2 repeats, alternate model)", 4);
  const alt = runRunner(dir, CAT, ["--questions", CONTROL_SUBSET, "--repeats", "2", "--model", ALT_MODEL], "A3 alt model").run;
  recordCreated({ kind: "run", id: alt.run_id, scenario: "A3", keepAsEvidence: true });
  ingestAndAggregate(dir, CAT);
  shared.alt = alt;
  const client = await AppClient.login("client1", env("E2E_CLIENT1_EMAIL"), env("E2E_CLIENT1_PASSWORD"));
  const diff = await client.get(`/api/runs/compare?category=${CAT}&baseline=${r1.run_id}&compared=${alt.run_id}`);
  const same = await client.get(`/api/runs/compare?category=${CAT}&baseline=${r1.run_id}&compared=${r2.run_id}`);
  const keys = (diff.body.comparison?.config_differences ?? []).map((d: any) => d.key);
  evidence("A3a", { compare_status: diff.status, config_differences: diff.body.comparison?.config_differences, same_config_differences: same.body.comparison?.config_differences });
  assert.equal(diff.status, 200);
  assert.notEqual(alt.config_hash, r1.config_hash);
  assert.ok(keys.includes("model"), `config_differences keys: ${keys.join(", ")}`);
  assert.deepEqual(same.body.comparison?.config_differences, [], "identical configs show no differences");
});

function oneSessionRun(dir: string, label: string) {
  return runRunner(dir, CAT, ["--questions", "image-api-01", "--repeats", "1", "--model", MODEL], label).run;
}

test("A3b code prompt change -> effective-prompt hash changes; docs-only change -> only the requested hash", () => {
  const dir = worktree("branch-hash", headSha(), { fresh: true });
  const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=e2e-test", "-c", "user.email=e2e-test@agentsq.test", ...a], { cwd: dir, encoding: "utf-8" });
  sessionEstimate("A3b (baseline + code change + docs change, 1 session each)", 3);
  const cfg = (run: any) => JSON.parse(run.config_json);
  const base = oneSessionRun(dir, "A3b baseline");

  const runnerFile = path.join(dir, "runner", "run.ts");
  const original = fs.readFileSync(runnerFile, "utf-8");
  fs.writeFileSync(runnerFile, original.replace("Be decisive, as you would be for a real developer.", "Be decisive, as you would be for a real developer. (e2e-test change)"));
  git("commit", "-qam", "e2e-test: throwaway runner prompt change");
  const codeChange = oneSessionRun(dir, "A3b runner prompt changed");
  git("reset", "-q", "--hard", "HEAD~1");

  const docFile = path.join(dir, "docs", "session-prompt.md");
  fs.appendFileSync(docFile, "\n<!-- e2e-test change -->\n");
  git("commit", "-qam", "e2e-test: throwaway docs prompt change");
  const docChange = oneSessionRun(dir, "A3b docs prompt changed");
  git("reset", "-q", "--hard", "HEAD~1");

  const reverted = git("status", "--porcelain", "runner", "docs").trim();
  const rows = { base: cfg(base), code: cfg(codeChange), doc: cfg(docChange) };
  evidence("A3b", {
    baseline: { config_hash: base.config_hash, effective_prompt_hash: rows.base.effective_prompt_hash, prompt_doc_hash: rows.base.prompt_doc_hash },
    runner_prompt_changed: { config_hash: codeChange.config_hash, effective_prompt_hash: rows.code.effective_prompt_hash, prompt_doc_hash: rows.code.prompt_doc_hash },
    docs_prompt_changed: { config_hash: docChange.config_hash, effective_prompt_hash: rows.doc.effective_prompt_hash, prompt_doc_hash: rows.doc.prompt_doc_hash },
    reverted_clean: reverted === "",
  });
  assert.notEqual(rows.code.effective_prompt_hash, rows.base.effective_prompt_hash, "runner prompt change must change effective_prompt_hash");
  assert.notEqual(codeChange.config_hash, base.config_hash, "and therefore config_hash");
  assert.equal(rows.code.prompt_doc_hash, rows.base.prompt_doc_hash);
  assert.notEqual(rows.doc.prompt_doc_hash, rows.base.prompt_doc_hash, "docs change must change the requested-prompt (doc) hash");
  assert.equal(rows.doc.effective_prompt_hash, rows.base.effective_prompt_hash, "docs change must not change effective_prompt_hash");
  assert.equal(docChange.config_hash, base.config_hash, "docs change must not change config_hash");
  assert.equal(reverted, "", "both throwaway commits reverted");
});

// ---------------------------------------------------------------- A4
test("A4a Cloudinary subset without control questions -> warning + control unavailable", async () => {
  const { dir, r1 } = shared;
  sessionEstimate("A4a (1 non-control question x a x 2 repeats)", 2);
  const { run, out } = runRunner(dir, CAT, ["--questions", "agentic-media-01", "--repeats", "2", "--model", MODEL], "A4 no control");
  recordCreated({ kind: "run", id: run.run_id, scenario: "A4", keepAsEvidence: true });
  ingestAndAggregate(dir, CAT);
  const client = await AppClient.login("client1", env("E2E_CLIENT1_EMAIL"), env("E2E_CLIENT1_PASSWORD"));
  const cmp = await client.get(`/api/runs/compare?category=${CAT}&baseline=${r1.run_id}&compared=${run.run_id}`);
  const warning = out.split("\n").find((l) => /Warning/.test(l)) ?? null;
  const uiLabel = fs.readFileSync(path.join(ROOT, "components", "RunsCompare.tsx"), "utf-8").includes("Control comparison unavailable");
  evidence("A4a", { run_id: run.run_id, runner_warning: warning, compare_status: cmp.status, control: cmp.body.comparison?.control?.available, ui_label_present: uiLabel });
  assert.ok(warning, "runner printed a control-set warning");
  assert.equal(cmp.status, 200);
  assert.equal(cmp.body.comparison.control.available, false);
  assert.ok(uiLabel, "UI shows 'Control comparison unavailable'");
});

test("A4b category with no control set -> unavailable, not an error", async () => {
  const { dir } = shared;
  sessionEstimate(`A4b (${OTHER}: 1 question x a x 2 repeats, run twice)`, 4);
  const question = JSON.parse(fs.readFileSync(path.join(ROOT, "categories", `${OTHER}.json`), "utf-8")).questions[0].id;
  const a = runRunner(dir, OTHER, ["--questions", question, "--repeats", "2", "--model", MODEL], "A4b run 1");
  const b = runRunner(dir, OTHER, ["--questions", question, "--repeats", "2", "--model", MODEL], "A4b run 2");
  for (const r of [a.run, b.run]) recordCreated({ kind: "run", id: r.run_id, scenario: "A4", keepAsEvidence: true });
  ingestAndAggregate(dir, OTHER);
  const admin = await AppClient.login("admin", env("E2E_ADMIN_EMAIL"), env("E2E_ADMIN_PASSWORD"));
  const cmp = await admin.get(`/api/runs/compare?category=${OTHER}&baseline=${a.run.run_id}&compared=${b.run.run_id}`);
  evidence("A4b", { category: OTHER, runs: [a.run.run_id, b.run.run_id], control_set: a.run.control_set, compare_status: cmp.status, control: cmp.body.comparison?.control?.available, error: cmp.body.error ?? null });
  shared.otherRuns = [a.run.run_id, b.run.run_id];
  assert.equal(a.run.control_set, null);
  assert.equal(cmp.status, 200, `compare returned ${cmp.status}: ${cmp.body.error ?? ""}`);
  assert.equal(cmp.body.comparison.control.available, false);
});

// ---------------------------------------------------------------- A5
test("A5 run comparison access: other category denied, Cloudinary client and admin allowed", async () => {
  const { r1, r2 } = shared;
  const q = `/api/runs/compare?category=${CAT}&baseline=${r1.run_id}&compared=${r2.run_id}`;
  const other = await AppClient.login("other", env("E2E_OTHER_CLIENT_EMAIL"), env("E2E_OTHER_CLIENT_PASSWORD"));
  const client = await AppClient.login("client1", env("E2E_CLIENT1_EMAIL"), env("E2E_CLIENT1_PASSWORD"));
  const admin = await AppClient.login("admin", env("E2E_ADMIN_EMAIL"), env("E2E_ADMIN_PASSWORD"));
  const [o, c, a, oList] = [await other.get(q), await client.get(q), await admin.get(q), await other.get(`/api/runs?category=${CAT}`)];
  const leakedIds = (oList.body.runs ?? []).filter((r: any) => r.category === CAT).map((r: any) => r.run_id);
  evidence("A5", { other_compare: o.status, other_error: o.body.error, other_list_cloudinary_runs: leakedIds.length, client_compare: c.status, admin_compare: a.status });
  assert.notEqual(o.status, 200, "other-category client must not get the comparison");
  assert.equal(o.body.comparison, undefined);
  assert.equal(leakedIds.length, 0, "other-category client must not list Cloudinary runs");
  assert.equal(c.status, 200);
  assert.equal(a.status, 200);
  assert.ok(c.body.comparison && a.body.comparison);
});

// ---------------------------------------------------------------- A6
test("A6 fix retest via API completes through scripts/retest-runner.ts", async (t) => {
  const { dir } = shared;
  const supabase = stagingAdmin();
  const { data: fixes } = await supabase.from("fixes").select("title, linked_question_ids_json").eq("category", CAT);
  const linked = (fixes ?? [])
    .map((f) => ({ title: f.title as string, ids: JSON.parse((f.linked_question_ids_json as string) || "[]") as string[] }))
    .filter((f) => f.ids.length > 0)
    .sort((x, y) => x.ids.length - y.ids.length);
  if (!linked.length) return t.skip("no Cloudinary fix has linked questions in the e2e dataset");
  const fix = linked[0];
  sessionEstimate(`A6 (retest-runner reruns ${fix.ids.length} question(s) x 3 phrasings, default model)`, fix.ids.length * 3);
  const client = await AppClient.login("client1", env("E2E_CLIENT1_EMAIL"), env("E2E_CLIENT1_PASSWORD"));
  // A retest measures before and after the change went live (T-04), so the
  // fix is marked implemented first; that stamps the go-live time.
  const implemented = await client.request("PATCH", "/api/fixes/status", { category: CAT, fixTitle: fix.title, changeState: "implemented" });
  assert.equal(implemented.status, 200, String(implemented.body.error ?? ""));
  // confirm: the fix went live seconds ago, so the retest route warns first (IMP-06).
  const started = await client.post("/api/fixes/retest", { category: CAT, fixTitle: fix.title, requestRerun: true, confirm: true });
  const runner = tsx(dir, "scripts/retest-runner.ts", [], { label: "retest-runner" });
  const after = await client.get(`/api/fixes/retest?category=${CAT}&fixTitle=${encodeURIComponent(fix.title)}`);
  const retest = (after.body.retests ?? []).find((r: any) => r.id === started.body.retest?.id);
  if (started.body.retest?.id) recordCreated({ kind: "other", id: `fix_retests:${started.body.retest.id}`, scenario: "A6", keepAsEvidence: true });
  evidence("A6", { fix_title: fix.title, linked_questions: fix.ids, start_status: started.status, retest_id: started.body.retest?.id, runner_done_line: runner.out.split("\n").find((l) => /done - retest/.test(l)) ?? null, retest_after: retest });
  assert.equal(started.status, 200);
  assert.ok(started.body.retest?.rerun_requested_at, "rerun requested");
  assert.match(runner.out, /done - retest #\d+ compared/);
  assert.ok(retest?.retest_computed_at, "retest has a computed comparison");
});
