import assert from "node:assert/strict";
import test from "node:test";
import { comparisonsFor, hasClientComparison } from "./contextComparison";
import { activeProfiles } from "./stackProfiles";
import { groupOf } from "./profileGroups";

test("each client opens on its own comparison; others keep cloud and devices (SC-12)", () => {
  assert.deepEqual(comparisonsFor("canva"), ["suite", "size"]);
  assert.deepEqual(comparisonsFor("docker"), ["devices"]);
  assert.deepEqual(comparisonsFor("transloadit"), ["language"]);
  assert.deepEqual(comparisonsFor("clay"), ["crm", "size"]);
  assert.deepEqual(comparisonsFor("appsflyer"), ["framework", "size"]);
  assert.deepEqual(comparisonsFor("some-new-client"), ["cloud", "devices"]);
  assert.equal(hasClientComparison("aws"), true);
  assert.equal(hasClientComparison("some-new-client"), false);
});

test("every comparison a client uses splits that client's profiles into at least two groups", () => {
  const slugs = ["canva", "asana", "aws", "cloudinary", "groundcover", "docker", "transloadit", "clay", "appsflyer", "uploadcare", "cognee"];
  for (const slug of slugs) {
    for (const by of comparisonsFor(slug)) {
      const groups = new Set(activeProfiles(slug).map((p) => groupOf(p, by)).filter(Boolean));
      assert.ok(groups.size >= 2, `${slug} by ${by}`);
    }
  }
});
