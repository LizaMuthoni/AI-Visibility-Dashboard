import { test } from "node:test";
import assert from "node:assert/strict";
import { computeMeasuredInstalls, isSandboxSession, type MeasuredSession } from "./measuredInstalls";
import { realBuildsLine, realBuildsOutput, visibilityOverviewOutput } from "./mcpOutput";

const names = new Map([
  ["appsflyer", "AppsFlyer"],
  ["branch", "Branch"],
]);

const build = (id: string, over: Partial<MeasuredSession> = {}): MeasuredSession => ({ session_id: id, runner: "sandbox", ...over });

test("answer sessions are not builds", () => {
  assert.equal(isSandboxSession({ runner: "sandbox" }), true);
  assert.equal(isSandboxSession({ runner: "openai" }), false);
  const m = computeMeasuredInstalls([{ session_id: "a", runner: "openai", installed: true }], new Map([["a", "appsflyer"]]), "appsflyer", names);
  assert.equal(m.n_builds, 0);
  assert.equal(m.brand_installed, 0);
});

test("counts brand installs, configuration, task checks and what was installed instead", () => {
  const sessions = [
    build("s1", { installed: true, configured_correctly: true, task_completed: true }),
    build("s2", { installed: true, configured_correctly: false, task_completed: false }),
    build("s3", { installed: true, configured_correctly: true, task_completed: null }),
    build("s4", { installed: false, install_trace: { built_itself: true } }),
  ];
  const vendor = new Map<string, string | null>([
    ["s1", "appsflyer"],
    ["s2", "appsflyer"],
    ["s3", "branch"],
  ]);
  const m = computeMeasuredInstalls(sessions, vendor, "appsflyer", names);
  assert.equal(m.n_builds, 4);
  assert.equal(m.brand_installed, 2);
  assert.equal(m.brand_installed_pct, 0.5);
  assert.equal(m.brand_configured, 1);
  assert.equal(m.n_task_measured, 2);
  assert.equal(m.brand_task_completed, 1);
  assert.equal(m.n_built_itself, 1);
  assert.deepEqual(m.installed_by_vendor, [
    { entity_id: "appsflyer", name: "AppsFlyer", n: 2, is_brand: true },
    { entity_id: "branch", name: "Branch", n: 1, is_brand: false },
  ]);
});

test("builds that considered the brand but installed something else are counted", () => {
  const seen = new Map([
    ["s1", new Set(["appsflyer", "branch"])],
    ["s2", new Set(["appsflyer"])],
    ["s3", new Set(["branch"])],
  ]);
  const m = computeMeasuredInstalls(
    [build("s1", { installed: true }), build("s2", { installed: true }), build("s3", { installed: false })],
    new Map([
      ["s1", "branch"],
      ["s2", "appsflyer"],
    ]),
    "appsflyer",
    names,
    seen
  );
  assert.equal(m.brand_considered, 1);
  assert.equal(realBuildsOutput(m)?.brand_considered_not_installed_pct, 33);
});

test("a vendor credited without a recorded install is not counted", () => {
  const m = computeMeasuredInstalls([build("s1", { installed: null })], new Map([["s1", "appsflyer"]]), "appsflyer", names);
  assert.equal(m.brand_installed, 0);
  assert.deepEqual(m.installed_by_vendor, []);
});

test("MCP output says real builds aren't measured until one runs, then reports them", () => {
  assert.equal(realBuildsOutput(undefined), null);
  assert.match(realBuildsLine(undefined), /not measured yet/);
  const m = computeMeasuredInstalls(
    [build("s1", { installed: true, configured_correctly: true }), build("s2", { installed: true })],
    new Map([
      ["s1", "appsflyer"],
      ["s2", "branch"],
    ]),
    "appsflyer",
    names
  );
  assert.deepEqual(realBuildsOutput(m), {
    builds: 2,
    brand_installed_pct: 50,
    brand_configured_correctly_pct: 100,
    brand_considered_not_installed_pct: 0,
    brand_task_completed_pct: null,
    installed_instead: [{ name: "Branch", builds: 1 }],
  });
  assert.match(realBuildsLine(m), /Real builds \(2.*brand installed 50%, configured correctly in 100% of installs; installed instead: Branch \(1\)/);
  const out = visibilityOverviewOutput("AppsFlyer", { brand_first_pct: 0.3, brand_seen_pct: 0.6, n_sessions: 10, n_questions: 2, n_sites_read: 5, measured_installs: m });
  assert.equal(out.real_builds?.builds, 2);
});
