import assert from "node:assert/strict";
import test from "node:test";
import { ALL_FEATURES_ON, resolveFeatures } from "./clientFeatures";
import { isMenuItemActive, menuFor, NAV_MENU } from "./navMenu";

const labels = (items: { shownLabel: string }[]) => items.map((i) => i.shownLabel);

test("a client with the default switches gets Josh's menu", () => {
  assert.deepEqual(labels(menuFor(true, resolveFeatures(null, false))), [
    "Get started",
    "Overview",
    "Context Manager",
    "Coding agents",
    "Prompts",
    "Sources & Pages",
    "Fix list",
    "Sessions",
  ]);
});

test("a client's switches add AI models, Approvals and Experiments back", () => {
  const menu = labels(menuFor(true, resolveFeatures({ ai_models: true, approvals: true, experiments: true }, false)));
  assert.deepEqual(menu, ["Get started", "Overview", "Context Manager", "Coding agents", "AI models", "Prompts", "Sources & Pages", "Fix list", "Approvals", "Sessions", "Experiments"]);
  assert.ok(!menu.includes("Competitors") && !menu.includes("AgentSq Plugin"));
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
  assert.equal(isMenuItemActive(coding, "/agentsq-plugin", true), true);
  assert.equal(isMenuItemActive(sources, "/pages", true), true);
  assert.equal(isMenuItemActive(sources, "/pages", false), false);
  assert.equal(isMenuItemActive(sources, "/sources-extra", true), false);
  assert.equal(isMenuItemActive(NAV_MENU.find((i) => i.href === "/overview")!, "/overview/x", false), true);
});
