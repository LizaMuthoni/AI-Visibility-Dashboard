import assert from "node:assert/strict";
import test from "node:test";
import { hashConfig, hashEffectiveConfig } from "./runs";
import { compareRunMetrics, computeRunMetrics, configDifferences, summarizeRepeats } from "./run-metrics";

test("config hashes ignore object key ordering but detect changed values", () => {
  assert.equal(hashConfig({ model: "m", tools: ["search"] }), hashConfig({ tools: ["search"], model: "m" }));
  assert.notEqual(hashConfig({ model: "m" }), hashConfig({ model: "other" }));
});

test("effective config hashes ignore the documentation prompt hash but include the runtime prompt hash", () => {
  assert.equal(
    hashEffectiveConfig({ model: "m", prompt_doc_hash: "doc-a", effective_prompt_hash: "runtime" }),
    hashEffectiveConfig({ model: "m", prompt_doc_hash: "doc-b", effective_prompt_hash: "runtime" })
  );
  assert.notEqual(
    hashEffectiveConfig({ model: "m", prompt_doc_hash: "doc-a", effective_prompt_hash: "runtime-a" }),
    hashEffectiveConfig({ model: "m", prompt_doc_hash: "doc-a", effective_prompt_hash: "runtime-b" })
  );
});

test("repeat summaries report count, mean, and range while ignoring missing values", () => {
  assert.deepEqual(summarizeRepeats([0.25, null, 0.75, undefined]), {
    n: 2,
    mean: 0.5,
    min: 0.25,
    max: 0.75,
  });
  assert.deepEqual(summarizeRepeats([null]), { n: 0, mean: null, min: null, max: null });
});

test("config differences are stable and include null for missing keys", () => {
  assert.deepEqual(configDifferences({ model: "a", seed: null }, { model: "b", provider: "x" }), [
    { key: "model", baseline: "a", compared: "b" },
    { key: "provider", baseline: null, compared: "x" },
  ]);
});

test("run metrics summarize rates across repeat indices and separate control questions", () => {
  const sessions = [
    { session_id: "a1", question_id: "q1", vertical: "v1", repeat_index: 1 },
    { session_id: "a2", question_id: "q1", vertical: "v1", repeat_index: 2 },
    { session_id: "b1", question_id: "q2", vertical: "v1", repeat_index: 1 },
    { session_id: "b2", question_id: "q2", vertical: "v1", repeat_index: 2 },
  ];
  const mentions = [
    { session_id: "a1", entity_id: "brand", position: 1, framing: "recommended" },
    { session_id: "a2", entity_id: "rival", position: 1, framing: "recommended" },
    { session_id: "a2", entity_id: "brand", position: 2, framing: "alternative" },
    { session_id: "b1", entity_id: "brand", position: 1, framing: "recommended" },
  ];
  const metrics = computeRunMetrics(sessions, mentions, "brand", "control", ["q2"]);
  assert.equal(metrics.questions[0].brand_seen.mean, 1);
  assert.equal(metrics.questions[0].brand_seen.min, 1);
  assert.equal(metrics.questions[0].brand_seen.max, 1);
  assert.equal(metrics.control.available, true);
  assert.equal(metrics.control.overall?.first_pick.mean, 0.5);
  assert.equal(metrics.targeted.overall.n_sessions, 2);
});

test("run comparison reports control delta only when the same control set exists in both runs", () => {
  const sessions = [{ session_id: "s", question_id: "q", vertical: "v", repeat_index: 1 }];
  const baseline = computeRunMetrics(sessions, [], "brand", "control", ["q"]);
  const compared = computeRunMetrics(sessions, [{ session_id: "s", entity_id: "brand", position: 1, framing: "recommended" }], "brand", "control", ["q"]);
  const result = compareRunMetrics(baseline, compared, { model: "a" }, { model: "b" });
  assert.equal(result.control.available, true);
  assert.equal(result.control.brand_seen_delta, 1);
  assert.equal(result.questions.length, 0);
  assert.equal(result.control.questions.length, 1);
  assert.deepEqual(result.config_differences, [{ key: "model", baseline: "a", compared: "b" }]);

  const missingControl = computeRunMetrics(sessions, [], "brand", null, []);
  assert.equal(compareRunMetrics(baseline, missingControl, {}, {}).control.available, false);
});