import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import { ownLlm, parseOwnLlmConfig, platformLlm, platformLlmMissingKey, platformLlmProvider, verifyOwnLlmKey } from "./llm";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

type Call = { url: string; headers: Headers; body: unknown };

/** Answers each request from the first route whose key appears in its URL. */
function mockFetch(routes: Record<string, { status?: number; body: unknown }>): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const headers = new Headers(init?.headers);
    calls.push({ url, headers, body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
    const match = Object.keys(routes).find((key) => url.includes(key));
    const route = match ? routes[match] : { status: 404, body: { error: { message: "no route" } } };
    return new Response(JSON.stringify(route.body), {
      status: route.status ?? 200,
      headers: { "content-type": "application/json", "request-id": "req_test" },
    });
  }) as typeof fetch;
  return calls;
}

const CLAUDE_MESSAGE = (stopReason: string, text: string) => ({
  id: "msg_1",
  type: "message",
  role: "assistant",
  model: "claude-opus-5-5",
  content: text ? [{ type: "text", text }] : [],
  stop_reason: stopReason,
  stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 5 },
});

test("saved config: rows from before providers existed mean OpenRouter", () => {
  assert.deepEqual(parseOwnLlmConfig({}), { provider: "openrouter", model: null });
  assert.deepEqual(parseOwnLlmConfig(undefined), { provider: "openrouter", model: null });
  assert.deepEqual(parseOwnLlmConfig({ provider: "anthropic", model: " claude-opus-5-5 " }), { provider: "anthropic", model: "claude-opus-5-5" });
  assert.deepEqual(parseOwnLlmConfig({ provider: "mistral" }), { provider: "openrouter", model: null });
});

test("Gemini needs a model name", async () => {
  const result = await verifyOwnLlmKey("gemini", "AIza-test", null);
  assert.deepEqual(result, { ok: false, error: "Name the Google Gemini model to use." });
});

test("a key the provider rejects gets a plain message", async () => {
  mockFetch({ "api.openai.com/v1/models": { status: 401, body: { error: { message: "Incorrect API key" } } } });
  const result = await verifyOwnLlmKey("openai", "sk-bad", null);
  assert.deepEqual(result, { ok: false, error: "OpenAI didn't accept that key. Check it and try again." });
});

test("an Anthropic key is checked against its model list, defaulting to Claude Opus 5.5", async () => {
  mockFetch({
    "api.anthropic.com/v1/models": {
      body: { data: [{ id: "claude-opus-5-5", type: "model", display_name: "Claude Opus 5.5", created_at: "2026-01-01T00:00:00Z" }], has_more: false, first_id: "claude-opus-5-5", last_id: "claude-opus-5-5" },
    },
  });
  assert.deepEqual(await verifyOwnLlmKey("anthropic", "sk-ant-test", null), { ok: true, model: "claude-opus-5-5" });
  assert.deepEqual(await verifyOwnLlmKey("anthropic", "sk-ant-test", "claude-unknown"), {
    ok: false,
    error: "Anthropic (Claude) doesn't list a model called \"claude-unknown\" for this key.",
  });
});

test("Gemini model ids match with or without the models/ prefix", async () => {
  mockFetch({ "generativelanguage.googleapis.com": { body: { object: "list", data: [{ id: "models/gemini-test-flash", object: "model", created: 0, owned_by: "google" }] } } });
  assert.deepEqual(await verifyOwnLlmKey("gemini", "AIza-test", "gemini-test-flash"), { ok: true, model: "gemini-test-flash" });
});

test("OpenRouter checks the key itself, and without a model follows the platform's choice", async () => {
  const calls = mockFetch({
    "openrouter.ai/api/v1/key": { body: { data: { label: "test" } } },
    "openrouter.ai/api/v1/models": { body: { data: [{ id: "openai/gpt-5.4-mini", object: "model", created: 0, owned_by: "openai" }] } },
  });
  assert.deepEqual(await verifyOwnLlmKey("openrouter", "sk-or-v1-test", null), { ok: true, model: null });
  assert.equal(calls[0].url, "https://openrouter.ai/api/v1/key");
  assert.equal(calls[0].headers.get("authorization"), "Bearer sk-or-v1-test");

  mockFetch({ "openrouter.ai/api/v1/key": { status: 401, body: { error: { message: "No auth" } } } });
  assert.deepEqual(await verifyOwnLlmKey("openrouter", "sk-or-bad", null), { ok: false, error: "OpenRouter didn't accept that key. Check it and try again." });
});

test("Claude calls use low effort, server-side fallbacks and room for thinking", async () => {
  const calls = mockFetch({ "api.anthropic.com/v1/messages": { body: CLAUDE_MESSAGE("end_turn", "Draft copy") } });
  const llm = ownLlm("sk-ant-test", { provider: "anthropic", model: "claude-opus-5-5" });
  const text = await llm.complete({ system: "Be brief.", messages: [{ role: "user", content: "Write it" }], maxTokens: 700 });

  assert.equal(text, "Draft copy");
  const body = calls[0].body as Record<string, unknown>;
  assert.equal(body.model, "claude-opus-5-5");
  assert.equal(body.max_tokens, 16000);
  assert.equal(body.system, "Be brief.");
  assert.deepEqual(body.output_config, { effort: "low" });
  assert.equal(body.fallbacks, "default");
  assert.match(calls[0].headers.get("anthropic-beta") ?? "", /server-side-fallback-2026-07-01/);
  assert.equal(calls[0].url, "https://api.anthropic.com/v1/messages");
  assert.equal(calls[0].headers.get("authorization"), "Bearer sk-ant-test");
});

test("a Claude refusal is an error, not an empty draft", async () => {
  mockFetch({ "api.anthropic.com/v1/messages": { body: CLAUDE_MESSAGE("refusal", "") } });
  const llm = ownLlm("sk-ant-test", { provider: "anthropic", model: "claude-opus-5-5" });
  await assert.rejects(llm.complete({ messages: [{ role: "user", content: "x" }], maxTokens: 700 }), /declined/);
});

test("an OpenAI key runs on the model saved with it", async () => {
  const calls = mockFetch({
    "api.openai.com/v1/chat/completions": {
      body: { id: "c1", object: "chat.completion", created: 0, model: "gpt-5.4-mini", choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "Hi" } }] },
    },
  });
  const llm = ownLlm("sk-test", { provider: "openai", model: "gpt-5.4-mini" });
  assert.equal(await llm.complete({ messages: [{ role: "user", content: "x" }], maxTokens: 700, openRouterModel: "openai/gpt-5.6-terra" }), "Hi");
  assert.equal((calls[0].body as { model: string }).model, "gpt-5.4-mini");
});

/** Sets env vars for one test, restoring them afterwards. */
function withEnv(vars: Record<string, string | undefined>, run: () => Promise<void> | void) {
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(vars)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  const restore = () => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };
  return Promise.resolve().then(run).finally(restore);
}

test("platform LLM: Claude for every client unless PLATFORM_LLM_CLAUDE says none or lists only some", () =>
  withEnv({ PLATFORM_LLM_CLAUDE: undefined }, async () => {
    assert.equal(platformLlmProvider("canva"), "claude");
    assert.equal(platformLlmProvider(), "claude");
    process.env.PLATFORM_LLM_CLAUDE = "none";
    assert.equal(platformLlmProvider("canva"), "openrouter");
    process.env.PLATFORM_LLM_CLAUDE = "appsflyer, canva";
    assert.equal(platformLlmProvider("canva"), "claude");
    assert.equal(platformLlmProvider("asana"), "openrouter");
    assert.equal(platformLlmProvider(), "openrouter");
    process.env.PLATFORM_LLM_CLAUDE = "all";
    assert.equal(platformLlmProvider("asana"), "claude");
  }));

test("platform LLM: the missing key named is the one that client's provider needs", () =>
  withEnv({ PLATFORM_LLM_CLAUDE: "canva", ANTHROPIC_API_KEY: undefined, OPENROUTER_API_KEY: "sk-or-test" }, () => {
    assert.equal(platformLlmMissingKey("asana"), null);
    assert.equal(platformLlmMissingKey("canva"), "ANTHROPIC_API_KEY is not configured on the server.");
  }));

test("platform LLM on Claude calls Anthropic directly with the platform key and Claude Opus 5.5", () =>
  withEnv({ PLATFORM_LLM_CLAUDE: "canva", ANTHROPIC_API_KEY: "sk-ant-test", PLATFORM_CLAUDE_MODEL: undefined }, async () => {
    const calls = mockFetch({ "api.anthropic.com/v1/messages": { body: CLAUDE_MESSAGE("end_turn", "Answer") } });
    const text = await platformLlm("canva").complete({ messages: [{ role: "user", content: "Hi" }], maxTokens: 500, openRouterModel: "openai/gpt-5.4-mini" });
    assert.equal(text, "Answer");
    assert.equal(calls[0].url, "https://api.anthropic.com/v1/messages");
    assert.equal(calls[0].headers.get("authorization"), "Bearer sk-ant-test");
    assert.equal((calls[0].body as { model: string }).model, "claude-opus-5-5");
  }));
