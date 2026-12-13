import assert from "node:assert/strict";
import test from "node:test";
import { builtItself, namesCustomBuild } from "./builtItself";

const DIY = new Set(["sharp", "ffmpeg"]);

test("a do-it-yourself option as the first choice counts as built it itself", () => {
  assert.equal(builtItself({ name: "Sharp", entity_id: "sharp" }, DIY), true);
  assert.equal(builtItself({ name: "Cloudinary", entity_id: "cloudinary" }, DIY), false);
});

test("an untracked first choice counts only when it says it's a custom build", () => {
  assert.equal(builtItself({ name: "Custom Node.js/Python enrichment orchestration layer", entity_id: null }, DIY), true);
  assert.equal(builtItself({ name: "Build your own uploader with presigned URLs", entity_id: null }, DIY), true);
  assert.equal(builtItself({ name: "In-house attribution service", entity_id: null }, DIY), true);
  // An untracked library or service may be a product we don't track yet.
  assert.equal(builtItself({ name: "react-native-background-upload", entity_id: null }, DIY), false);
  assert.equal(builtItself({ name: "Sim", entity_id: null }, DIY), false);
});

test("no first choice isn't built it itself, and a tracked product named custom-something stays a product", () => {
  assert.equal(builtItself(null, DIY), false);
  assert.equal(builtItself({ name: null, entity_id: null }, DIY), false);
  assert.equal(builtItself({ name: "Custom.io", entity_id: "customerio" }, DIY), false);
});

test("custom-build wording", () => {
  for (const name of ["Custom solution", "homegrown script", "Roll your own with FFmpeg", "from scratch", "DIY with S3"]) assert.equal(namesCustomBuild(name), true, name);
  for (const name of ["Customer.io", "Branch", "", null]) assert.equal(namesCustomBuild(name), false, String(name));
});
