import assert from "node:assert/strict";
import test from "node:test";
import { computeModelResults, MIN_MODEL_SESSIONS, providerOf, UNKNOWN_MODEL, type ModelSessionInput } from "./agentModels";

function many(count: number, s: ModelSessionInput): ModelSessionInput[] {
  return Array.from({ length: count }, () => ({ ...s }));
}

test("each model gets its own installed, considered and not-considered shares, most sessions first", () => {
  const rows = computeModelResults(
    [
      ...many(5, { model: "claude-opus-4-1", brand_installed: true, brand_mentioned: true, winner: "AppsFlyer" }),
      ...many(5, { model: "claude-opus-4-1", brand_installed: false, brand_mentioned: true, winner: "Branch" }),
      ...many(15, { model: "claude-sonnet-4-5", brand_installed: false, brand_mentioned: false, winner: "Adjust" }),
      ...many(15, { model: "claude-sonnet-4-5", brand_installed: true, brand_mentioned: true, winner: "AppsFlyer" }),
    ],
    "Anthropic"
  );

  assert.deepEqual(
    rows.map((r) => r.model),
    ["claude-sonnet-4-5", "claude-opus-4-1"]
  );
  const [sonnet, opus] = rows;
  assert.equal(sonnet.n_sessions, 30);
  assert.equal(sonnet.enough, true);
  assert.equal(sonnet.installed_pct, 0.5);
  assert.equal(sonnet.considered_pct, 0);
  assert.equal(sonnet.not_considered_pct, 0.5);
  assert.equal(sonnet.provider, "Anthropic");

  assert.equal(opus.n_sessions, 10);
  assert.equal(opus.enough, 10 >= MIN_MODEL_SESSIONS);
  assert.equal(opus.installed_pct, 0.5);
  assert.equal(opus.considered_pct, 0.5);
  assert.equal(opus.not_considered_pct, 0);
  assert.equal(opus.top_install?.pct, 0.5);
});

test("sessions with no model are grouped, and nothing installed leaves no top install", () => {
  const [row] = computeModelResults([{ model: null, brand_installed: false, brand_mentioned: false, winner: null }], "OpenAI");
  assert.equal(row.model, UNKNOWN_MODEL);
  assert.equal(row.provider, "OpenAI");
  assert.equal(row.top_install, null);
  assert.equal(row.not_considered_pct, 1);
});

test("the provider comes from a provider/model id, else the agent's vendor", () => {
  assert.equal(providerOf("anthropic/claude-sonnet-4.5", "Anthropic"), "Anthropic");
  assert.equal(providerOf("bedrock/claude-sonnet-4-5", "Anthropic"), "Amazon Bedrock");
  assert.equal(providerOf("someone/model-x", "Google"), "someone");
  assert.equal(providerOf("gpt-5-codex", "OpenAI"), "OpenAI");
});
