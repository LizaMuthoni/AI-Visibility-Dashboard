import assert from "node:assert/strict";
import test from "node:test";
import { considered } from "./outcomes";

test("considered counts mentions where the vendor was not installed", () => {
  assert.equal(considered(0.73, 0.34), 0.73 - 0.34);
  assert.equal(considered(58 + 50, 50), 58);
  assert.equal(considered(0.4, 0.4), 0);
  assert.equal(considered(0, 0), 0);
  // Never negative, even if rounding puts installed a hair above mentioned.
  assert.equal(considered(0.3, 0.31), 0);
});
