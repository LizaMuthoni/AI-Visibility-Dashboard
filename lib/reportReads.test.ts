import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { getOverviewInsights } from "./overviewInsights";
import { getPlatformActions, getBrandOutcomeMetrics, getSessionsList, type OverviewStudy } from "./queries";
import { getRunChoices } from "./run-store";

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
