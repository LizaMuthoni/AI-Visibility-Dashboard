import assert from "node:assert/strict";
import test from "node:test";
import { ALL_FEATURES_ON, featureForHref, featuresForSession, parseFeatureUpdate, resolveFeatures } from "./clientFeatures";

test("with nothing stored, a client gets today's defaults", () => {
  assert.deepEqual(resolveFeatures(null, false), { ai_models: false, sandbox: true, approvals: false, experiments: true });
  assert.equal(resolveFeatures(undefined, true).ai_models, true);
});

test("stored switches win; junk is ignored", () => {
  assert.deepEqual(resolveFeatures({ ai_models: true, approvals: true, sandbox: "yes", other: true }, false), {
    ai_models: true,
    sandbox: true,
    approvals: true,
    experiments: true,
  });
  assert.deepEqual(resolveFeatures({ experiments: false }, false).experiments, false);
});

test("staff see every feature; a client sees their own switches", () => {
  assert.deepEqual(featuresForSession({ role: "admin" }, { ai_models: false }, false), ALL_FEATURES_ON);
  assert.deepEqual(featuresForSession({ role: "viewer" }, null, false), ALL_FEATURES_ON);
  assert.equal(featuresForSession({ role: "client" }, { ai_models: true }, false).ai_models, true);
  assert.equal(featuresForSession({ role: "client" }, null, false).ai_models, false);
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
