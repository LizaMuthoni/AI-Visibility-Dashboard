import assert from "node:assert/strict";
import test from "node:test";
import { competitorOutput, visibilityOverviewOutput } from "./mcpOutput";

test("overview uses Installed, Considered and Not considered, adding up to 100", () => {
  const out = visibilityOverviewOutput("Brand X", { brand_first_pct: 0.18, brand_seen_pct: 0.64, n_sessions: 36, n_questions: 12, n_sites_read: 40 });
  assert.deepEqual(out, {
    brand: "Brand X",
    brand_installed_pct: 18,
    brand_considered_pct: 46,
    brand_not_considered_pct: 36,
    sessions: 36,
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
