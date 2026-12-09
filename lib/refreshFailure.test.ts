import assert from "node:assert/strict";
import test from "node:test";
import { refreshFailureEmail, refreshHint } from "./refreshFailure";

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
