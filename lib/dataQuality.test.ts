import assert from "node:assert/strict";
import test from "node:test";
import { dropsToZero, emptyRuns, ingestIssues, oddRetests, summaryEmail, type SnapshotRow } from "./dataQuality";

test("each rejected session file is an issue with the file and why", () => {
  const issues = ingestIssues("acme", [{ file: "s1.json", errors: ["invalid JSON (Unexpected token)", "missing vendors"] }]);
  assert.deepEqual(issues, [
    { category: "acme", kind: "ingest_rejected", ref: "s1.json", subject: "data/sessions/acme/s1.json", reason: "invalid JSON (Unexpected token) missing vendors" },
  ]);
});

test("T-05: a retest compared with itself is flagged, a real one isn't", () => {
  const base = { change_live_at: null, baseline_run_id: null, retest_run_id: null, category: "cloudinary", fix_title: "Defend the MCP lead" };
  const issues = oddRetests([
    { ...base, id: 1, baseline_computed_at: "2026-11-02T10:00:00Z", retest_computed_at: "2026-11-02T10:00:00Z" },
    { ...base, id: 2, baseline_computed_at: "2026-11-02T10:00:00Z", retest_computed_at: "2026-11-09T10:00:00Z" },
    { ...base, id: 3, baseline_computed_at: "2026-11-02T10:00:00Z", retest_computed_at: null },
  ]);
  assert.deepEqual(
    issues.map((i) => i.ref),
    ["retest:1"]
  );
  assert.match(issues[0].reason, /same snapshot/);
});

const snap = (category: string, computed_at: string, seen: number, first: number, n = 100): SnapshotRow => ({ category, computed_at, n_sessions: n, brand_seen_pct: seen, brand_first_pct: first });

test("a drop to zero between the last two snapshots is flagged, steady zero isn't", () => {
  const issues = dropsToZero([
    snap("acme", "2026-12-01T00:00:00Z", 0.6, 0.3),
    snap("acme", "2026-12-08T00:00:00Z", 0.4, 0),
    snap("beta", "2026-12-01T00:00:00Z", 0, 0),
    snap("beta", "2026-12-08T00:00:00Z", 0, 0),
    snap("gamma", "2026-12-08T00:00:00Z", 0, 0),
    snap("delta", "2026-12-01T00:00:00Z", 0.5, 0.2, 40),
    snap("delta", "2026-12-08T00:00:00Z", 0, 0, 0),
  ]);
  assert.deepEqual(
    issues.map((i) => i.category),
    ["acme", "delta"]
  );
  assert.match(issues[0].reason, /installs fell from 30% to 0%/);
  assert.match(issues[1].reason, /mentions fell from 50% to 0%, installs fell from 20% to 0%, sessions fell from 40 to 0/);
});

test("recorded runs with no sessions are flagged, legacy batches and runs in progress aren't", () => {
  const issues = emptyRuns(
    [
      { run_id: "aaaaaaaa-1", category: "canva", started_at: "2026-12-07T06:20:00Z", is_legacy: false },
      { run_id: "bbbbbbbb-2", category: "canva", started_at: "2026-12-07T06:20:00Z", is_legacy: false },
      { run_id: "legacy-canva", category: "canva", started_at: "2026-10-01T00:00:00Z", is_legacy: true },
      { run_id: "cccccccc-3", category: "canva", started_at: "2026-12-09T10:00:00Z", is_legacy: false },
    ],
    new Map([["bbbbbbbb-2", 21]]),
    new Date("2026-12-09T12:00:00Z")
  );
  assert.deepEqual(
    issues.map((i) => i.ref),
    ["run:aaaaaaaa-1"]
  );
  assert.equal(issues[0].subject, "Run aaaaaaaa (started 2026-12-07)");
});

test("a refresh run whose sessions a later run of the same agent replaced isn't empty", () => {
  const run = (id: string, at: string, agent: string, runner = "openai-sdk") => ({ run_id: id, category: "appsflyer", started_at: at, is_legacy: false, runner, agent });
  const issues = emptyRuns(
    [
      run("mon-gpt", "2026-12-15T06:02:00Z", "gpt-5.4-mini"),
      run("tue-gpt", "2026-12-16T06:02:00Z", "gpt-5.4-mini"),
      run("mon-grok", "2026-12-15T06:05:00Z", "grok-4.3"),
      run("tue-grok-failed", "2026-12-16T06:05:00Z", "grok-4.3"),
      run("mon-claude", "2026-12-15T07:00:00Z", "claude-code-sdk", "agent-sdk"),
    ],
    new Map([
      ["tue-gpt", 21],
      ["mon-grok", 21],
    ]),
    new Date("2026-12-16T13:00:00Z")
  );
  // Monday's GPT run was replaced by Tuesday's; Tuesday's failed Grok run and
  // the Claude Code run that never had sessions are still reported.
  assert.deepEqual(issues.map((i) => i.ref).sort(), ["run:mon-claude", "run:tue-grok-failed"]);
});

test("the summary lists what's new and links to Monitoring", () => {
  const email = summaryEmail(ingestIssues("acme", [{ file: "s<1>.json", errors: ["bad"] }]), 4, "https://app.agentsq.co/admin/monitoring?tab=data-quality");
  assert.equal(email.subject, "AgentSq data quality: 1 new issue");
  assert.match(email.html, /4 open in all/);
  assert.match(email.html, /s&lt;1&gt;\.json/);
  assert.match(email.html, /tab=data-quality/);
});

test("a long summary lists the first 20 and says how many more", () => {
  const many = ingestIssues("acme", Array.from({ length: 25 }, (_, i) => ({ file: `s${i}.json`, errors: ["bad"] })));
  const email = summaryEmail(many, 25, "https://app.agentsq.co/admin/monitoring?tab=data-quality");
  assert.equal((email.html.match(/<li>/g) ?? []).length, 20);
  assert.match(email.html, /And 5 more\./);
});
