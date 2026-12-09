import assert from "node:assert/strict";
import test from "node:test";
import { checkRetest, describeGap, startWarning, type RetestCheckInput } from "./retestSafeguards";

const base: RetestCheckInput = {
  change_live_at: "2026-11-01T09:00:00Z",
  baseline_computed_at: "2026-10-30T09:00:00Z",
  retest_computed_at: "2026-11-05T09:00:00Z",
  baseline_run_id: "run-before",
  retest_run_id: "run-after",
  retest_measured_from: "2026-11-04T09:00:00Z",
  baseline_session_ids: ["a", "b"],
  retest_session_ids: ["c", "d"],
};

test("a retest with a new run, days after the change went live, is a result", () => {
  assert.deepEqual(checkRetest(base), { reportable: true, problems: [], warnings: [] });
});

test("a pending retest has nothing to check", () => {
  assert.equal(checkRetest({ ...base, retest_computed_at: null }).reportable, true);
});

test("the same run on both sides is not a result", () => {
  const check = checkRetest({ ...base, retest_run_id: "run-before" });
  assert.equal(check.reportable, false);
  assert.match(check.problems[0], /same run/);
});

test("reusing the baseline's sessions is not a result", () => {
  const check = checkRetest({ ...base, retest_session_ids: ["b", "c"] });
  assert.equal(check.reportable, false);
  assert.match(check.problems[0], /reuses 1 of the baseline's 2 sessions/);
});

test("T-05: older snapshot retests taken at the same moment or minutes apart are not results", () => {
  const legacy = { ...base, baseline_run_id: null, retest_run_id: null, baseline_session_ids: null, retest_session_ids: null, change_live_at: null };
  const same = checkRetest({ ...legacy, baseline_computed_at: "2026-11-02T10:00:00Z", retest_computed_at: "2026-11-02T10:00:00Z" });
  assert.equal(same.reportable, false);
  assert.match(same.problems[0], /same snapshot \(2 Nov 2026\)/);

  const minutes = checkRetest({ ...legacy, baseline_computed_at: "2026-11-13T14:39:32Z", retest_computed_at: "2026-11-13T14:41:13Z" });
  assert.equal(minutes.reportable, false);
  assert.match(minutes.problems[0], /2 minutes after the baseline/);

  assert.equal(checkRetest({ ...legacy, baseline_computed_at: "2026-11-02T10:00:00Z", retest_computed_at: "2026-11-06T10:00:00Z" }).reportable, true);
});

test("an after run soon after the change went live is reported with a warning", () => {
  const check = checkRetest({ ...base, retest_measured_from: "2026-11-01T15:00:00Z" });
  assert.equal(check.reportable, true);
  assert.match(check.warnings[0], /6 hours after the change went live/);
});

test("starting a retest warns until the change has been live a day", () => {
  const live = "2026-12-09T08:00:00Z";
  assert.match(startWarning(live, new Date("2026-12-09T10:00:00Z"))!, /went live 2 hours ago.*10 Dec 2026/);
  assert.match(startWarning(live, new Date("2026-12-08T10:00:00Z"))!, /isn't live yet/);
  assert.equal(startWarning(live, new Date("2026-12-10T09:00:00Z")), null);
  assert.equal(startWarning(null), null);
});

test("gaps read in minutes, hours or days", () => {
  assert.equal(describeGap(60_000), "1 minute");
  assert.equal(describeGap(3 * 3_600_000), "3 hours");
  assert.equal(describeGap(72 * 3_600_000), "3 days");
});
