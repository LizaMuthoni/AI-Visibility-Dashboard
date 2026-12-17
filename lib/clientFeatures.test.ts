import assert from "node:assert/strict";
import test from "node:test";
import { ALL_FEATURES_ON, featureForHref, featuresForSession, parseFeatureUpdate, resolveFeatures } from "./clientFeatures";

test("with nothing stored, a client gets the defaults: AI models, Approvals and Experiments off (JA-05, SC-13)", () => {
  assert.deepEqual(resolveFeatures(null, true), { ai_models: false, sandbox: true, approvals: false, experiments: false });
  assert.equal(resolveFeatures(undefined, false).ai_models, false);
});

test("stored switches win; junk is ignored", () => {
  assert.deepEqual(resolveFeatures({ ai_models: true, approvals: true, sandbox: "yes", other: true }, true), {
    ai_models: true,
    sandbox: true,
    approvals: true,
    experiments: false,
  });
  assert.deepEqual(resolveFeatures({ experiments: true }, false).experiments, true);
});

test("staff see every feature, AI models only while they are shown at all; a client sees their own switches", () => {
  assert.deepEqual(featuresForSession({ role: "admin" }, { ai_models: false }, true), ALL_FEATURES_ON);
  assert.deepEqual(featuresForSession({ role: "viewer" }, null, true), ALL_FEATURES_ON);
  // Off for everyone since 17 Dec, staff included.
  assert.equal(featuresForSession({ role: "admin" }, null, false).ai_models, false);
  assert.equal(featuresForSession({ role: "team" }, null, false).sandbox, true);
  assert.equal(featuresForSession({ role: "client" }, { ai_models: true }, true).ai_models, true);
  assert.equal(featuresForSession({ role: "client" }, null, true).ai_models, false);
  // NEXT_PUBLIC_SHOW_AI_MODELS "0" keeps them off even when switched on for a client.
  assert.equal(featuresForSession({ role: "client" }, { ai_models: true }, false).ai_models, false);
});

test("pages map to their feature", () => {
  assert.equal(featureForHref("/models"), "ai_models");
  assert.equal(featureForHref("/models?category=acme"), "ai_models");
  assert.equal(featureForHref("/approvals"), "approvals");
  assert.equal(featureForHref("/overview"), null);
  assert.equal(featureForHref("/modelsx"), null);
});

test("an update takes only known features with true or false", () => {
  assert.deepEqual(parseFeatureUpdate({ ai_models: true, approvals: false }), { ai_models: true, approvals: false });
  assert.equal(parseFeatureUpdate({ ai_models: "on" }), null);
  assert.equal(parseFeatureUpdate({ billing: true }), null);
  assert.equal(parseFeatureUpdate({}), null);
  assert.equal(parseFeatureUpdate([true]), null);
});
