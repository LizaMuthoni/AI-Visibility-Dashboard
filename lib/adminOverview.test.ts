import assert from "node:assert/strict";
import test from "node:test";
import { buildClientRows, buildFixPipeline, buildSalesRows, buildSpend, buildWorkload } from "./adminOverview";
import { costNotice, estimateActionCostUsd, formatUsd } from "./costEstimates";

const cats = [
  { slug: "acme", brand: "Acme", is_demo: false },
  { slug: "demo", brand: "Demo", is_demo: true },
];

test("client rows count sessions, last run, fixes and login status", () => {
  const rows = buildClientRows({
    categories: cats,
    accounts: [{ category: "acme", status: "active" }],
    sessions: [
      { category: "acme", agent: "codex-cli" },
      { category: "acme", agent: "codex-cli" },
    ],
    runs: [
      { category: "acme", started_at: "2026-12-01T10:00:00Z" },
      { category: "acme", started_at: "2026-12-05T10:00:00Z" },
    ],
    fixes: [{ category: "acme" }, { category: "acme" }, { category: "acme" }],
    fixStatuses: [
      { category: "acme", status: "done", change_state: "implemented", owner_id: null },
      { category: "acme", status: "ignored", change_state: "none", owner_id: null },
    ],
  });
  const acme = rows.find((r) => r.category === "acme")!;
  assert.equal(acme.status, "active");
  assert.equal(acme.sessions, 2);
  assert.equal(acme.lastRunAt, "2026-12-05T10:00:00Z");
  assert.equal(acme.fixesTotal, 3);
  assert.equal(acme.fixesDone, 1);
  assert.equal(acme.fixesOpen, 1);
  const demo = rows.find((r) => r.category === "demo")!;
  assert.equal(demo.status, "no login");
  assert.equal(demo.lastRunAt, null);
});

test("fix pipeline puts every fix in exactly one stage", () => {
  const rows = buildFixPipeline({
    categories: [cats[0]],
    fixes: [1, 2, 3, 4, 5, 6].map(() => ({ category: "acme" })),
    fixStatuses: [
      { category: "acme", status: "in_progress", change_state: "none", owner_id: null },
      { category: "acme", status: "in_progress", change_state: "draft_returned", owner_id: null },
      { category: "acme", status: "in_progress", change_state: "implemented", owner_id: null },
      { category: "acme", status: "done", change_state: "implemented", owner_id: null },
      { category: "acme", status: "ignored", change_state: "none", owner_id: null },
    ],
  });
  const r = rows[0];
  assert.deepEqual([r.notStarted, r.inProgress, r.draftReturned, r.implemented, r.done, r.ignored], [1, 1, 1, 1, 1, 1]);
});

test("workload groups open and resolved requests by owner and finds the oldest", () => {
  const rows = buildWorkload(
    [
      { category: "a", status: "open", urgency: "high", owner_id: "t1", created_at: "2026-12-03T00:00:00Z", resolved_at: null },
      { category: "a", status: "in_progress", urgency: "medium", owner_id: "t1", created_at: "2026-12-01T00:00:00Z", resolved_at: null },
      { category: "a", status: "done", urgency: "medium", owner_id: "t1", created_at: "2026-11-01T00:00:00Z", resolved_at: "2026-11-02T00:00:00Z" },
      { category: "a", status: "open", urgency: null, owner_id: null, created_at: "2026-12-04T00:00:00Z", resolved_at: null },
    ],
    [{ id: "t1", name: "Robley" }]
  );
  assert.equal(rows[0].owner, "Robley");
  assert.equal(rows[0].open, 2);
  assert.equal(rows[0].urgent, 1);
  assert.equal(rows[0].resolved, 1);
  assert.equal(rows[0].oldestOpenAt, "2026-12-01T00:00:00Z");
  assert.equal(rows[1].owner, "Unassigned");
});

test("spend estimates sessions by agent tier and counts only paid, succeeded actions", () => {
  const rows = buildSpend({
    categories: [cats[0]],
    sessions: [
      { category: "acme", agent: "codex-cli" },
      { category: "acme", agent: "some-model" },
    ],
    actions: [
      { category: "acme", action_type: "fix_draft", state: "succeeded" },
      { category: "acme", action_type: "fix_draft", state: "failed" },
      { category: "acme", action_type: "help_email", state: "succeeded" },
    ],
  });
  assert.equal(rows[0].aiActions, 1);
  assert.ok(rows[0].totalUsd > 0);
  assert.equal(rows[0].totalUsd, rows[0].studyUsd + rows[0].actionUsd);
});

test("sales rows give a sentence for studied clients and sort them first", () => {
  const rows = buildSalesRows(cats, [
    { category: "acme", brand_first_pct: 0.152, brand_seen_pct: 0.404, n_sessions: 48, pct_reads_not_brand: 0.6 },
  ]);
  assert.equal(rows[0].category, "acme");
  assert.match(rows[0].headline, /Acme in 40% of 48 sessions and chose it first in 15%/);
  assert.equal(rows[1].headline, "No study run yet.");
});

test("sales headlines format cached shares once, including zero and one", () => {
  const rows = buildSalesRows(cats, [
    { category: "acme", brand_seen_pct: 33 / 42, brand_first_pct: 21 / 42, n_sessions: 42, pct_reads_not_brand: null },
    { category: "demo", brand_seen_pct: 1, brand_first_pct: 0, n_sessions: 8, pct_reads_not_brand: null },
  ]);
  assert.equal(rows[0].headline, "Agents named Acme in 79% of 42 sessions and chose it first in 50%.");
  assert.equal(rows[1].headline, "Agents named Demo in 100% of 8 sessions and chose it first in 0%.");
});

test("cost notice is null for free actions and states the estimate for paid ones", () => {
  assert.equal(costNotice("help_email"), null);
  assert.match(costNotice("fix_draft") ?? "", /about \$0\.12/);
  assert.equal(estimateActionCostUsd("nope"), 0);
  assert.equal(formatUsd(0), "$0");
  assert.equal(formatUsd(0.004), "under $0.01");
});
