import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { getOverviewInsights } from "./overviewInsights";
import { getPlatformActions, getBrandOutcomeMetrics, getSessionsList, getOverviewFixes, type OverviewStudy } from "./queries";
import { getRunChoices } from "./run-store";
import { getOverviewPageMetrics } from "./metrics";

function fixture(t: TestContext, tables: Record<string, unknown[]>) {
  const env = { SUPABASE_URL: process.env.SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY };
  process.env.SUPABASE_URL = "https://example.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only";
  t.after(() => {
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const requests: URL[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    requests.push(url);
    return Response.json(tables[url.pathname.split("/").pop()!] ?? []);
  });
  return requests;
}

test("request-local study data cannot be used for another category", async () => {
  const study = { category: "first" } as OverviewStudy;
  await assert.rejects(getOverviewInsights("second", "coding-agent", study), /category mismatch/);
  await assert.rejects(getPlatformActions("second", "coding-agent", 3, study), /category mismatch/);
  await assert.rejects(getBrandOutcomeMetrics("second", "coding-agent", study), /category mismatch/);
});

test("the full Sessions list joins evidence only to the selected category and group", async (t) => {
  const requests = fixture(t, {
    entities: [{ id: "brand", role: "brand" }],
    sessions: [{ session_id: "one", agent: "codex-cli" }, { session_id: "two", agent: "model" }],
    mentions: [{ session_id: "one", entity_id: "brand", raw_name: "Example", position: 1, framing: "recommended" }],
    sources: [{ session_id: "one" }, { session_id: "two" }, { session_id: "two" }],
  });
  const list = await getSessionsList("example", undefined, undefined, undefined, "coding-agent");
  assert.equal(requests.length, 4);
  assert.ok(requests.every((url) => url.searchParams.get("category") === "eq.example"));
  assert.deepEqual(list.map((s) => [s.session_id, s.brand_installed, s.n_sources]), [["one", true, 1]]);
});

test("the run picker sends only IDs, dates and display labels and falls back to the runner", async (t) => {
  fixture(t, { runs: [
    { run_id: "a", started_at: "2026-12-18", runner: "cli", config_json: '{"model":"model A","flag":true}' },
    { run_id: "b", started_at: "2026-12-17", runner: "cli", config_json: "invalid" },
  ] });
  assert.deepEqual(await getRunChoices("example"), [
    { run_id: "a", started_at: "2026-12-18", model: "model A" },
    { run_id: "b", started_at: "2026-12-17", model: "cli" },
  ]);
});

test("Overview batches grouped metrics with only the study date and legacy agent counts pooled", async (t) => {
  const requests = fixture(t, { metrics_cache: [
    { key: "overview", computed_at: "2026-12-18", value_json: '{"n_sessions":144}' },
    { key: "coding-agent:overview", computed_at: "earlier", value_json: '{"n_sessions":42}' },
    { key: "coding-agent:tag_summary", value_json: '[{"tag":"docs"}]' },
    { key: "agents", value_json: '[{"agent":"claude-code","count":2}]' },
  ] });
  const metrics = await getOverviewPageMetrics("example", "coding-agent");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].searchParams.get("category"), "eq.example");
  assert.match(requests[0].searchParams.get("key")!, /coding-agent:tag_summary/);
  assert.equal(metrics.overview?.n_sessions, 42);
  assert.equal(metrics.runDate, "2026-12-18");
  assert.deepEqual(metrics.tagSummary, [{ tag: "docs" }]);
  assert.equal(metrics.agentCounts[0].count, 2);
  const models = await getOverviewPageMetrics("example", "model");
  assert.equal(models.overview, null);
  assert.deepEqual(models.agentCounts, []);
  assert.deepEqual(models.tagSummary, []);
  assert.doesNotMatch(requests[1].searchParams.get("key")!, /agents/);
});

test("Overview retains card content and status without loading retests", async (t) => {
  const requests = fixture(t, {
    fixes: [{ id: 1, rank: 1, title: "Docs", model_urls_json: '[{"url":"https://example.org"}]' },
      { id: 2, rank: 2, title: "Package", model_urls_json: "[]" }],
    fix_status: [{ fix_title: "Docs", status: "done" }],
  });
  const cards = await getOverviewFixes("example");
  assert.deepEqual(cards.map(card => card.status), ["done", "open"]);
  assert.equal(cards[0].model_urls[0].url, "https://example.org");
  assert.equal(requests.length, 2);
  assert.ok(requests.every(url => url.searchParams.get("category") === "eq.example"));
  assert.ok(requests.every(url => !url.pathname.includes("retests")));
});
