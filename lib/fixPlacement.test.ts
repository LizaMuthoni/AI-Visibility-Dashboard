import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { buildFixPrompt, fixPlacement } from "./fixPlacement";

test("own-site and rival fixes are on-site; listings and third-party publishing are off-site", () => {
  assert.equal(fixPlacement("yours"), "on_site");
  assert.equal(fixPlacement("rival"), "on_site");
  assert.equal(fixPlacement("your-listing"), "off_site");
  assert.equal(fixPlacement("publish-here"), "off_site");
  assert.equal(fixPlacement("request-mention"), "off_site");
  assert.equal(fixPlacement(null), null);
  assert.equal(fixPlacement("unknown-tag"), null);
});

test("every fix in data/fixes gets a placement", () => {
  const dir = new URL("../data/fixes/", import.meta.url);
  for (const file of readdirSync(dir)) {
    const fixes = JSON.parse(readFileSync(new URL(file, dir), "utf8")) as { title: string; surface_tag: string | null }[];
    for (const fix of fixes) assert.notEqual(fixPlacement(fix.surface_tag), null, `${file}: "${fix.title}" (${fix.surface_tag})`);
  }
});

test("off-site prompts ask for content to publish elsewhere instead of editing the brand's pages", () => {
  const fix = { action: "Claim the G2 listing", why: null, model_urls: [{ url: "https://www.g2.com/x" }] };
  assert.match(buildFixPrompt({ ...fix, placement: "on_site" }, "Acme"), /^Update the relevant page\(s\) for Acme/);
  const offSite = buildFixPrompt({ ...fix, placement: "off_site" }, "Acme");
  assert.match(offSite, /^Prepare the content Acme needs to publish or submit on third-party sites/);
  assert.doesNotMatch(offSite, /Update the relevant page/);
});
