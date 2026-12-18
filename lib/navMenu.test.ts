import assert from "node:assert/strict";
import test from "node:test";
import { ALL_FEATURES_ON, resolveFeatures } from "./clientFeatures";
import { isMenuItemActive, isReportRoute, menuFor, NAV_MENU } from "./navMenu";

const labels = (items: { shownLabel: string }[]) => items.map((i) => i.shownLabel);

test("a client with the default switches sees coding agents only, the Plugin and Competitors (SC-13)", () => {
  assert.deepEqual(labels(menuFor(true, resolveFeatures(null, true))), [
    "Get started",
    "Overview",
    "Context Manager",
    "Coding agents",
    "AgentSq Plugin",
    "Prompts",
    "Competitors",
    "Sources & Pages",
    "Fix list",
    "Sessions",
  ]);
});

test("a client's switches add Approvals and Experiments, and can take AI models away", () => {
  const menu = labels(menuFor(true, resolveFeatures({ ai_models: false, approvals: true, experiments: true }, true)));
  assert.ok(menu.includes("Approvals") && menu.includes("Experiments"));
  assert.ok(!menu.includes("AI models") && menu.includes("AgentSq Plugin") && menu.includes("Competitors"));
});

test("an admin can switch AI models on for one client, unless AI models are off everywhere", () => {
  assert.ok(labels(menuFor(true, resolveFeatures({ ai_models: true }, true))).includes("AI models"));
  assert.ok(!labels(menuFor(true, resolveFeatures({ ai_models: true }, false))).includes("AI models"));
});

test("staff keep every item under its own name", () => {
  assert.deepEqual(labels(menuFor(false, ALL_FEATURES_ON)), NAV_MENU.map((i) => i.label));
});

test("every item explains itself in one line", () => {
  for (const item of NAV_MENU) {
    assert.ok(item.description.length > 20 && item.description.length < 120 && !item.description.includes("\n"), item.label);
  }
});

test("a client's Coding agents and Sources items stay lit on the pages they hold", () => {
  const coding = NAV_MENU.find((i) => i.href === "/coding-agents")!;
  const sources = NAV_MENU.find((i) => i.href === "/sources")!;
  assert.equal(isMenuItemActive(coding, "/agentsq-sandbox", true), true);
  assert.equal(isMenuItemActive(coding, "/agentsq-plugin", true), false);
  assert.equal(isMenuItemActive(sources, "/pages", true), true);
  assert.equal(isMenuItemActive(sources, "/pages", false), false);
  assert.equal(isMenuItemActive(sources, "/sources-extra", true), false);
  assert.equal(isMenuItemActive(NAV_MENU.find((i) => i.href === "/overview")!, "/overview/x", false), true);
});

test("the five report routes use document navigation with query and fragment intact", () => {
  const paths = ["/overview", "/prompts", "/competitors", "/sources", "/sessions"];
  assert.deepEqual(NAV_MENU.filter((item) => isReportRoute(item.href)).map((item) => item.href), paths);
  for (const path of paths) {
    assert.equal(isReportRoute(path + "?category=appsflyer&vertical=deep-linking"), true);
    assert.equal(isReportRoute(path + "#details"), true);
    assert.equal(isReportRoute(path + "/detail"), false);
  }
  assert.equal(isReportRoute("/fixes?next=/overview"), false);
  assert.equal(isReportRoute("/context-manager"), false);
});
