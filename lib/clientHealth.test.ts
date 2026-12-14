import assert from "node:assert/strict";
import test from "node:test";
import { buildHealthRows, type HealthFailedAction } from "./clientHealth";

const NOW = new Date("2026-12-09T12:00:00Z");
const categories = [
  { slug: "canva", brand: "Canva", is_demo: false },
  { slug: "asana", brand: "Asana", is_demo: true },
  { slug: "cloudinary", brand: "Cloudinary", is_demo: true },
];
const empty = { refreshes: [], runs: [], failedActions: [], approvals: [], activations: [], now: NOW, staleDays: 7 };

const dispatchFailed = (category: string, at: string, error = "fetch failed"): HealthFailedAction => ({
  category,
  action_type: "refresh_dispatch",
  requested_at: at,
  execution_result: { error },
  payload_snapshot: {},
});
const alert = (category: string, at: string, payload: HealthFailedAction["payload_snapshot"]): HealthFailedAction => ({
  category,
  action_type: "help_email",
  requested_at: at,
  execution_result: null,
  payload_snapshot: { kind: "refresh_failed", ...payload },
});

test("a client never refreshed, or not within the set days, is stale", () => {
  const rows = buildHealthRows({
    ...empty,
    categories,
    refreshes: [
      { category: "canva", computed_at: "2026-12-08T07:10:00Z" },
      { category: "cloudinary", computed_at: "2026-11-25T07:10:00Z" },
    ],
  });
  const stale = Object.fromEntries(rows.map((r) => [r.category, r.stale]));
  assert.deepEqual(stale, { canva: false, asana: true, cloudinary: true });
  assert.equal(buildHealthRows({ ...empty, categories, refreshes: [{ category: "cloudinary", computed_at: "2026-11-25T07:10:00Z" }], staleDays: 30 }).find((r) => r.category === "cloudinary")!.stale, false);
});

test("failures count only since the last successful refresh, newest first, with their error", () => {
  const [canva] = buildHealthRows({
    ...empty,
    categories: [categories[0]],
    refreshes: [{ category: "canva", computed_at: "2026-12-01T00:00:00Z" }],
    failedActions: [
      dispatchFailed("canva", "2026-11-29T20:38:00Z"), // before the good refresh: fixed since
      dispatchFailed("canva", "2026-12-05T10:00:00Z", "GitHub API returned 404"),
      alert("canva", "2026-12-06T10:00:00Z", { stage: "run", reason: "Ingest crashed" }),
    ],
  });
  assert.deepEqual(
    canva.failures.map((f) => [f.what, f.error]),
    [
      ["Refresh failed while running", "Ingest crashed"],
      ["Refresh couldn't start", "GitHub API returned 404"],
    ]
  );
});

test("a start alert isn't counted twice, and older alerts give their reason from the email", () => {
  const [canva] = buildHealthRows({
    ...empty,
    categories: [categories[0]],
    failedActions: [
      alert("canva", "2026-12-05T10:00:00Z", { stage: "start", reason: "fetch failed" }),
      alert("canva", "2026-12-06T10:00:00Z", { stage: "run", html: "<p>Refresh data for <strong>canva</strong> failed while running.</p>\n<p>Reason: Tom &amp; Jerry&#39;s run</p>" }),
    ],
  });
  assert.deepEqual(canva.failures.map((f) => f.error), ["Tom & Jerry's run"]);
});

test("a test run with no finish time long after it started didn't finish; a running one is fine", () => {
  const [canva] = buildHealthRows({
    ...empty,
    categories: [categories[0]],
    runs: [
      { run_id: "r1", category: "canva", started_at: "2026-12-08T00:00:00Z", finished_at: null },
      { run_id: "r2", category: "canva", started_at: "2026-12-09T11:00:00Z", finished_at: null },
      { run_id: "r0", category: "canva", started_at: "2026-12-07T00:00:00Z", finished_at: "2026-12-07T01:00:00Z" },
    ],
  });
  assert.equal(canva.lastRunAt, "2026-12-09T11:00:00Z");
  assert.deepEqual(canva.failures.map((f) => f.error), ["Run r1 has no finish time."]);
});

test("counts pending approvals and open activation requests, and sorts problems first", () => {
  const rows = buildHealthRows({
    ...empty,
    categories,
    refreshes: categories.map((c) => ({ category: c.slug, computed_at: "2026-12-09T00:00:00Z" })),
    failedActions: [dispatchFailed("cloudinary", "2026-12-09T06:00:00Z")],
    approvals: [{ category: "canva" }, { category: "canva" }],
    activations: [
      { category: "canva", status: "open" },
      { category: "canva", status: "in_progress" },
      { category: "canva", status: "done" },
    ],
  });
  assert.deepEqual(rows.map((r) => r.category), ["cloudinary", "asana", "canva"]);
  const canva = rows.find((r) => r.category === "canva")!;
  assert.equal(canva.pendingApprovals, 2);
  assert.equal(canva.openActivations, 2);
});

test("a refresh refused only because one was already running isn't a failed run (D-02)", () => {
  const [canva] = buildHealthRows({
    ...empty,
    categories: [categories[0]],
    failedActions: [
      { ...dispatchFailed("canva", "2026-12-09T10:00:00Z", "A pre-execution check failed."), pre_checks: [{ name: "category_scope", status: "pass" }, { name: "idempotency", status: "fail" }] },
      { ...dispatchFailed("canva", "2026-12-09T11:00:00Z", "A pre-execution check failed."), pre_checks: [{ name: "credential_scope", status: "fail" }] },
    ],
  });
  assert.deepEqual(canva.failures.map((f) => f.at), ["2026-12-09T11:00:00Z"]);
});
