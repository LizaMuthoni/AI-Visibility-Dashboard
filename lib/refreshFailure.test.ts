import assert from "node:assert/strict";
import test from "node:test";
import { refreshFailureEmail, refreshHint, refreshStillRunning, refusedAsDuplicate } from "./refreshFailure";

test("JA-03: a GitHub 404 on dispatch names the settings to check", () => {
  const email = refreshFailureEmail({ category: "appsflyer", stage: "start", reason: "GitHub API returned 404: Not Found", who: "liza@agentsq.co" });
  assert.equal(email.subject, "AgentSq: Refresh data failed for appsflyer");
  assert.match(email.html, /couldn't be started/);
  assert.match(email.html, /GH_REPO names the right repository/);
  assert.match(email.html, /Started by: liza@agentsq\.co/);
  assert.ok(!/GitHub Actions run/.test(email.html));
});

test("a failed workflow run links to it", () => {
  const email = refreshFailureEmail({ category: "canva", stage: "run", reason: "The workflow failed.", runUrl: "https://github.com/o/r/actions/runs/1" });
  assert.match(email.html, /failed while running/);
  assert.match(email.html, /href="https:\/\/github\.com\/o\/r\/actions\/runs\/1"/);
});

test("hints for missing settings and billing, none for the rest", () => {
  assert.match(refreshHint("GH_DISPATCH_TOKEN is not configured.")!, /missing its GitHub settings/);
  assert.match(refreshHint("The job was not started because recent account payments have failed")!, /billing/);
  assert.equal(refreshHint("ingest crashed"), null);
});

test("the reason is escaped", () => {
  assert.match(refreshFailureEmail({ category: "x", stage: "start", reason: "<script>" }).html, /&lt;script&gt;/);
});

test("a refresh counts as running until new data, a failure or 75 minutes", () => {
  const now = new Date("2026-12-14T10:00:00Z");
  const startedAt = "2026-12-14T09:30:00Z";
  assert.equal(refreshStillRunning({ startedAt, dataAt: "2026-12-14T06:10:00", failedAt: null, now }), true);
  assert.equal(refreshStillRunning({ startedAt, dataAt: "2026-12-14T09:50:00", failedAt: null, now }), false, "new data landed (computed_at has no zone)");
  assert.equal(refreshStillRunning({ startedAt, dataAt: null, failedAt: "2026-12-14T09:40:00Z", now }), false, "the run failed");
  assert.equal(refreshStillRunning({ startedAt: "2026-12-14T08:40:00Z", dataAt: null, failedAt: null, now }), false, "over 75 minutes ago");
  assert.equal(refreshStillRunning({ startedAt: null, dataAt: null, failedAt: null, now }), false);
});

test("a refresh refused only as a duplicate isn't a failure", () => {
  assert.equal(refusedAsDuplicate([{ name: "category_scope", status: "pass" }, { name: "idempotency", status: "fail" }]), true);
  assert.equal(refusedAsDuplicate([{ name: "idempotency", status: "fail" }, { name: "credential_scope", status: "fail" }]), false);
  assert.equal(refusedAsDuplicate([{ name: "idempotency", status: "pass" }]), false);
  assert.equal(refusedAsDuplicate(null), false);
});
