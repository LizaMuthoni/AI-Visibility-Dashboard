import assert from "node:assert/strict";
import test from "node:test";
import { safeNext } from "./safeNext";

test("keeps a path with its query, so a fix deep link survives sign-in", () => {
  assert.equal(safeNext("/fixes?category=appsflyer&fix=abc&tab=track"), "/fixes?category=appsflyer&fix=abc&tab=track");
  assert.equal(safeNext("/agentsq-plugin?category=canva&returnTo=%2Ffixes"), "/agentsq-plugin?category=canva&returnTo=%2Ffixes");
});

test("rejects addresses that leave the site", () => {
  for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "evil.example", "/ok\nhttps://evil"]) {
    assert.equal(safeNext(bad), null, bad);
  }
});

test("rejects empty values and the sign-in page itself", () => {
  assert.equal(safeNext(null), null);
  assert.equal(safeNext(""), null);
  assert.equal(safeNext("/signin?next=/overview"), null);
});
