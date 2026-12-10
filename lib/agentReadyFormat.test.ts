import { test } from "node:test";
import assert from "node:assert/strict";
import { agentReadyPromptBlock, checkAgentReady, draftKind, rulesFor } from "./agentReadyFormat";

const ids = (notes: { id: string }[]) => notes.map((n) => n.id).sort();

test("draftKind: off-site tags, failing setup, else a page", () => {
  assert.equal(draftKind({ surfaceTag: "publish-here", title: "Get listed", action: "Submit it" }), "off_site");
  assert.equal(draftKind({ surfaceTag: "yours", title: "Fix the steps where Canva's setup fails", action: "..." }), "setup");
  assert.equal(draftKind({ surfaceTag: "yours", title: "Make docs.example.com win the read", action: "Put the answer first" }), "page");
  assert.equal(draftKind({ title: "Make it win", action: "Agents open it" }), "page");
});

test("rulesFor: setup adds error blocks, off-site adds README copies", () => {
  const setup = rulesFor("setup").map((r) => r.id);
  assert.ok(setup.includes("error_blocks") && setup.includes("runnable_example"));
  assert.ok(!setup.includes("every_copy"));
  const offSite = rulesFor("off_site").map((r) => r.id);
  assert.ok(offSite.includes("every_copy") && !offSite.includes("error_blocks") && !offSite.includes("in_initial_html"));
  for (const kind of ["page", "setup", "off_site"] as const) assert.ok(rulesFor(kind).some((r) => r.id === "answer_first"));
});

test("prompt block lists the rules", () => {
  const block = agentReadyPromptBlock("setup");
  assert.match(block, /literal error message/);
  assert.match(block, /first one or two sentences/);
});

test("check: a short answer-first draft passes", () => {
  const draft = "# Upload images with Acme\n\nAcme uploads and resizes images in one call: `npm i @acme/sdk`, then `acme.upload(file)`.\n\nIt beats DIY because transforms are cached at the edge.";
  assert.deepEqual(checkAgentReady(draft, "page"), []);
});

test("check: a long first paragraph and a table are flagged", () => {
  const long = "Acme is a platform that ".repeat(20) + "does things.";
  const draft = `Why Acme\n\n${long}\n\n| | Acme | Rival |\n|---|---|---|\n| Price | $1 | $2 |`;
  assert.deepEqual(ids(checkAgentReady(draft, "page")), ["answer_first", "facts_in_sentences"]);
});

test("check: setup drafts need code and error/fix/outcome blocks", () => {
  assert.deepEqual(ids(checkAgentReady("Install it.\n\nThen run it.", "setup")), ["error_blocks", "runnable_example"]);
  const good = "Install with npm.\n\n```sh\nnpm i acme\n```\n\nError: `ACME_KEY missing`. Fix: set ACME_KEY. Expected: the upload returns a URL.";
  assert.deepEqual(checkAgentReady(good, "setup"), []);
});
