import assert from "node:assert/strict";
import test from "node:test";
import { leadingRival } from "./outcomes";
import { MCP_INSTRUCTIONS, competitorOutput, realBuildsLine, visibilityOverviewOutput } from "./mcpOutput";

test("overview uses Installed, Considered and Not considered, adding up to 100", () => {
  const out = visibilityOverviewOutput("Brand X", { brand_first_pct: 0.18, brand_seen_pct: 0.64, n_sessions: 36, n_questions: 12, n_sites_read: 40 });
  assert.deepEqual(out, {
    brand: "Brand X",
    headline: "Brand X was not installed in 82% of builds tested.",
    summary: ["Considered, not installed: 46%", "Not considered at all: 36%"],
    brand_installed_pct: 18,
    brand_considered_pct: 46,
    brand_not_considered_pct: 36,
    builds_tested: 36,
    developer_prompts: 12,
    distinct_sites_read: 40,
    real_builds: null,
  });
  assert.equal(out.brand_installed_pct + out.brand_considered_pct + out.brand_not_considered_pct, 100);
});

test("overview has none of the old pick or buyer wording", () => {
  const keys = Object.keys(visibilityOverviewOutput("B", { brand_first_pct: 0, brand_seen_pct: 0, n_sessions: 0, n_questions: 0, n_sites_read: 0 }));
  assert.ok(keys.every((k) => !/recommended|first|seen|buyer/.test(k)), keys.join(", "));
});

test("competitor rows give installed and considered (mentioned but not installed)", () => {
  assert.deepEqual(competitorOutput({ name: "Vendor A", first_pct: 0.5, seen_pct: 0.75 }), { name: "Vendor A", installed_pct: 50, considered_pct: 25 });
  assert.deepEqual(competitorOutput({ name: "Vendor B", first_pct: 0.3, seen_pct: 0.2 }), { name: "Vendor B", installed_pct: 30, considered_pct: 0 });
});

test("overview leads with the loss in builds and names the top competitor (SC-15)", () => {
  const out = visibilityOverviewOutput(
    "AppsFlyer",
    { brand_first_pct: 0.52, brand_seen_pct: 0.79, n_sessions: 42, n_questions: 7, n_sites_read: 15 },
    { name: "Branch", first_pct: 0.19 }
  );
  assert.equal(out.headline, "AppsFlyer was not installed in 48% of builds tested.");
  assert.deepEqual(out.summary, ["Considered, not installed: 27%", "Not considered at all: 21%", "Branch installed most often: 19%"]);
  assert.ok(!/answer|use case/i.test(JSON.stringify(out)));
});

test("MCP instructions carry the builds, scenarios and summary-first rules", () => {
  assert.match(MCP_INSTRUCTIONS, /never "answers"/);
  assert.match(MCP_INSTRUCTIONS, /"scenarios", not "use cases"/);
  assert.match(MCP_INSTRUCTIONS, /only when the user asks to fix it/);
});

test("no real-builds line until a sandbox build has run", () => {
  assert.equal(realBuildsLine(undefined), "");
});

test("the AppsFlyer overview reports both tied rivals using unrounded shares", () => {
  const rows = [
    { entity_id: "appsflyer", name: "AppsFlyer", first_pct: 21 / 42 },
    { entity_id: "adjust", name: "Adjust", first_pct: 8 / 42 },
    { entity_id: "branch", name: "Branch", first_pct: 8 / 42 },
  ];
  const out = visibilityOverviewOutput(
    "AppsFlyer",
    { brand_first_pct: 21 / 42, brand_seen_pct: 33 / 42, n_sessions: 42, n_questions: 7, n_sites_read: 15 },
    leadingRival(rows, "appsflyer")
  );
  assert.equal(out.headline, "AppsFlyer was not installed in 50% of builds tested.");
  assert.deepEqual(out.summary, ["Considered, not installed: 29%", "Not considered at all: 21%", "Adjust and Branch tied at 19% each"]);
  assert.equal(out.brand_installed_pct, 50);
  assert.equal(out.real_builds, null);
  assert.equal(leadingRival([{ ...rows[1], first_pct: 0.191 }, rows[2]], "appsflyer")?.tied, false);
  assert.equal(leadingRival([rows[0], { ...rows[1], first_pct: 0 }], "appsflyer"), null);
});
