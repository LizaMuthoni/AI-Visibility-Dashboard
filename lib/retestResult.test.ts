import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyRetest } from "./retestResult";

test("a 5-point rise in a 0-1 fraction is an improvement", () => {
  assert.equal(classifyRetest(0.7, 0.75), "improved");
});

test("a 5-point drop is a regression", () => {
  assert.equal(classifyRetest(0.75, 0.7), "regressed");
});

test("identical values are no change", () => {
  assert.equal(classifyRetest(0.727848101265823, 0.727848101265823), "no_change");
});

test("a move under one point is no change", () => {
  assert.equal(classifyRetest(0.5, 0.505), "no_change");
});

test("the one-point boundary itself is no change", () => {
  assert.equal(classifyRetest(0.5, 0.51), "no_change");
});
