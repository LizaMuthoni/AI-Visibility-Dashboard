import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { loadOverview } from "./overviewData";
import type { AuthSession } from "./auth/types";
import { getOverviewInsights } from "./overviewInsights";
import { getPlatformActions, getBrandOutcomeMetrics, getSessionsList, getOverviewFixes, startOverviewStudy, type OverviewStudy } from "./queries";
import { clientAgentGrants } from "./auth/provisioning";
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
    { key: "coding-agent:registries", value_json: '{"registries":[]}' },
    { key: "coding-agent:tag_summary", value_json: '[{"tag":"docs"}]' },
    { key: "agents", value_json: '[{"agent":"claude-code","count":2}]' },
  ] });
  const metrics = await getOverviewPageMetrics("example", "coding-agent");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].searchParams.get("category"), "eq.example");
  assert.match(requests[0].searchParams.get("key")!, /coding-agent:tag_summary/);
  assert.equal(metrics.overview?.n_sessions, 42);
  assert.match(requests[0].searchParams.get("key")!, /coding-agent:registries/);
  assert.deepEqual(metrics.registryCoverage, { registries: [] });
  assert.equal(metrics.runDate, "2026-12-18");
  assert.deepEqual(metrics.tagSummary, [{ tag: "docs" }]);
  assert.equal(metrics.agentCounts[0].count, 2);
  const models = await getOverviewPageMetrics("example", "model");
  assert.equal(models.overview, null);
  assert.equal(models.registryCoverage, null);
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

test("Overview shares session-indexed evidence across the scorecard, outcomes and site actions", async t => {
  const requests = fixture(t, {
    categories: [{ slug: "sample", brand: "Sample", brand_domain: "docs.sample.test" }],
    entities: [{ id: "brand", name: "Sample", role: "brand", domains_json: '["docs.sample.test"]', aliases_json: "[]" }],
    sessions: [
      { session_id: "one", agent: "codex-cli", runner: "cli", question_id: "q", vertical: "sdk", phrasing_id: "a" },
      { session_id: "other-tier", agent: "model", runner: "cli" },
      { session_id: "sandbox", agent: "codex-cli", runner: "sandbox" },
    ],
    mentions: [
      { session_id: "one", entity_id: "brand", raw_name: "Sample", position: 1, framing: "recommended", install_snippet: "npm i sample" },
      { session_id: "one", entity_id: "other", raw_name: "Other", position: 2, framing: "considered" },
    ],
    sources: [{ session_id: "one", domain: "docs.sample.test", url: "https://docs.sample.test/sdk" }],
  });
  const study = startOverviewStudy("sample", "coding-agent");
  const [insights, outcomes, platforms] = await Promise.all([
    getOverviewInsights("sample", "coding-agent", study),
    getBrandOutcomeMetrics("sample", "coding-agent", study),
    getPlatformActions("sample", "coding-agent", 3, study),
  ]);
  assert.equal(requests.filter(url => url.pathname.endsWith("/metrics_cache")).length, 1);
  assert.equal(insights?.sessions, 1);
  assert.equal(insights?.first, 1);
  assert.deepEqual(outcomes, { sessions: 1, installed: 1, installedWithCommand: 1 });
  assert.equal(platforms[0].top_pages[0].url, "https://docs.sample.test/sdk");
  for (const table of ["sources", "mentions"]) {
    const calls = requests.filter(url => url.pathname.endsWith("/" + table));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].searchParams.get("category"), "eq.sample");
    assert.equal(calls[0].searchParams.get("session_id"), "in.(one)");
    if (table === "sources") assert.equal(calls[0].searchParams.get("kind"), "eq.fetch");
  }
});

test("Overview skips empty groups and never reuses a different group's evidence", async t => {
  const requests = fixture(t, { sessions: [{ session_id: "cli", agent: "codex-cli", runner: "cli" }] });
  const study = startOverviewStudy("sample", "model");
  assert.deepEqual(await study.reads, []);
  assert.deepEqual(await study.mentions, []);
  assert.ok(!requests.some(url => /\/(sources|mentions)$/.test(url.pathname)));
  await assert.rejects(getOverviewInsights("sample", "coding-agent", study), /group mismatch/);
  await assert.rejects(getPlatformActions("sample", "coding-agent", 3, study), /group mismatch/);
  await assert.rejects(getBrandOutcomeMetrics("sample", "coding-agent", study), /group mismatch/);
});

test("Overview evidence keeps session filters bounded for large studies", async t => {
  const sessions = Array.from({ length: 201 }, (_, n) => ({ session_id: "s" + n, agent: "codex-cli", runner: "cli" }));
  const requests = fixture(t, { sessions });
  const study = startOverviewStudy("sample", "coding-agent");
  await Promise.all([study.reads, study.mentions]);
  for (const table of ["sources", "mentions"]) {
    const batches = requests.filter(url => url.pathname.endsWith("/" + table))
      .map(url => url.searchParams.get("session_id")!.slice(4, -1).split(","));
    assert.deepEqual(batches.map(batch => batch.length), [100, 100, 1]);
    assert.deepEqual(batches.flat(), sessions.map(s => s.session_id));
  }
});

test("client preview requests only the selected category's agent grants", async t => {
  const requests = fixture(t, { client_accounts: [{ allowed_agents: ["codex-cli"] }] });
  assert.deepEqual(await clientAgentGrants("sample"), ["codex-cli"]);
  assert.equal(requests[0].searchParams.get("select"), "allowed_agents");
  assert.equal(requests[0].searchParams.get("category"), "eq.sample");
});

test("a missing client preview account grants no agents", async t => {
  fixture(t, {});
  assert.deepEqual(await clientAgentGrants("absent"), []);
});

test("refresh reuses complete evidence only for the same viewer, study revision and time window", async t => {
  const tables = {
    categories: [{ slug: "fresh", brand: "Sample", brand_domain: "docs.sample.test" }],
    metrics_cache: [{ key: "coding-agent:overview", computed_at: "v1", value_json: '{"n_sessions":1}' }],
    entities: [{ id: "brand", name: "Sample", role: "brand", domains_json: '["docs.sample.test"]', aliases_json: "[]" }],
    questions: [{ id: "q", phrasing_a: "Install" }],
    sessions: [{ session_id: "first", agent: "codex-cli", runner: "cli", question_id: "q", vertical: "sdk", phrasing_id: "a" }],
    mentions: [{ session_id: "first", entity_id: "brand", raw_name: "Sample", position: 1, framing: "recommended", install_snippet: "install" }],
    sources: [{ session_id: "first", domain: "docs.sample.test", url: "https://docs.sample.test/sdk" }],
    fixes: [{ id: 1, rank: 1, title: "Docs", model_urls_json: "[]" }],
    fix_status: [{ fix_title: "Docs", status: "open" }],
  };
  const requests = fixture(t, tables);
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const user: AuthSession = { userId: "viewer", email: "", role: "client", clientId: "fresh", category: "fresh", allowedAgents: [] };
  async function run(viewer: AuthSession | null) {
    requests.length = 0;
    const result = await loadOverview("fresh", "coding-agent", Promise.resolve(viewer));
    await Promise.all([result.insights, result.platforms, result.outcomes]);
    assert.ok(requests.some(r => r.pathname.endsWith("/metrics_cache")));
    assert.ok(requests.some(r => r.pathname.endsWith("/fix_status")));
    return { loaded: requests.some(r => r.pathname.endsWith("/sources")), result };
  }
  const first = await run(user);
  assert.ok(first.loaded);
  tables.fix_status[0].status = "done";
  const next = await run(user);
  assert.equal(next.loaded, false);
  assert.equal(next.result.allFixes[0].status, "done");
  assert.deepEqual(await first.result.insights, await next.result.insights);
  assert.deepEqual(await first.result.platforms, await next.result.platforms);
  assert.deepEqual(await first.result.outcomes, await next.result.outcomes);
  assert.ok((await run({ ...user, userId: "other" })).loaded);
  assert.ok((await run({ ...user, allowedAgents: ["codex-cli"] })).loaded);
  assert.ok((await run({ ...user, viewingAs: true })).loaded);
  assert.ok((await run(null)).loaded);
  tables.metrics_cache[0].computed_at = "v2";
  assert.ok((await run(user)).loaded);
  assert.equal((await run(user)).loaded, false);
  now += 90_001;
  assert.ok((await run(user)).loaded);
  tables.metrics_cache[0].computed_at = "";
  assert.ok((await run(user)).loaded);
  assert.ok((await run(user)).loaded);
});
