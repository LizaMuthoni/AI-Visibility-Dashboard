import assert from "node:assert/strict";
import test from "node:test";
import { comparisonsFor, hasClientComparison } from "./contextComparison";
import { activeProfiles } from "./stackProfiles";
import { groupOf } from "./profileGroups";

test("each client opens on its own comparison; others keep cloud and devices (SC-12)", () => {
  assert.deepEqual(comparisonsFor("canva"), ["suite", "size"]);
  assert.deepEqual(comparisonsFor("docker"), ["devices"]);
  assert.deepEqual(comparisonsFor("transloadit"), ["language"]);
  assert.deepEqual(comparisonsFor("appsflyer"), ["cloud", "devices"]);
  assert.equal(hasClientComparison("aws"), true);
  assert.equal(hasClientComparison("appsflyer"), false);
});

test("every comparison a client uses splits today's profiles into at least two groups", () => {
  for (const slug of ["canva", "asana", "aws", "cloudinary", "groundcover", "docker", "transloadit"]) {
    for (const by of comparisonsFor(slug)) {
      const groups = new Set(activeProfiles().map((p) => groupOf({ id: p.id, os: p.os, cloud: p.cloud, tools: p.tools, language: p.language, size: p.size }, by)));
      assert.ok(groups.size >= 2, `${slug} by ${by}`);
    }
  }
});
