import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { deriveFixId, isFixId, parseFixReference } from "./fixId";

test("derived ids are stable and well formed", () => {
  const id = deriveFixId("cloudinary", "Give the video product pages something to win on");
  assert.equal(id, deriveFixId("cloudinary", "  give the video product pages something to win on "));
  assert.ok(isFixId(id));
  assert.notEqual(id, deriveFixId("canva", "Give the video product pages something to win on"));
});

test("references accept ids, legacy category:title refs and bare titles", () => {
  assert.deepEqual(parseFixReference("fx_0123456789"), { fixId: "fx_0123456789" });
  assert.deepEqual(parseFixReference("cloudinary:give the video pages something"), { title: "give the video pages something" });
  assert.deepEqual(parseFixReference("Claim the DAM listings: G2 and Capterra"), { title: "Claim the DAM listings: G2 and Capterra" });
});

test("every authored fix has a unique pinned id", () => {
  const dir = path.join(process.cwd(), "data", "fixes");
  const seen = new Set<string>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const fixes = JSON.parse(readFileSync(path.join(dir, file), "utf-8")) as { title: string; id?: string }[];
    for (const fix of fixes) {
      assert.ok(isFixId(fix.id), `${file}: "${fix.title}" has no pinned id`);
      assert.ok(!seen.has(fix.id), `${file}: duplicate id ${fix.id}`);
      seen.add(fix.id);
    }
  }
});
