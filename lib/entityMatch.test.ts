import assert from "node:assert/strict";
import test from "node:test";
import appsflyer from "../categories/appsflyer.json";
import { buildEntityMatcher } from "./entityMatch";

// Use the real aliases: a generic product description used to outrank
// "Adjust" and assign the first choice to the runner-up, AppsFlyer.
const match = buildEntityMatcher(
  appsflyer.entities.map(({ name, aliases, domains }) => ({ id: name, name, aliases, domains }))
);

test("AppsFlyer study keeps the named fraud vendor separate from the alternative", () => {
  assert.equal(match("Adjust Fraud Prevention Suite"), "Adjust");
  assert.equal(match("Adjust’s Fraud Prevention Suite"), "Adjust");
  assert.equal(match("Adjust's Fraud Prevention Suite"), "Adjust");
  assert.equal(match("AppsFlyer Protect360"), "AppsFlyer");
  assert.equal(match("Protect360"), "AppsFlyer");
  assert.equal(match("Fraud Prevention Suite"), null);
});
