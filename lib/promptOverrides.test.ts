import assert from "node:assert/strict";
import test from "node:test";
import {
  applyPromptOverrides,
  newPromptId,
  overridesFingerprint,
  phrasingProblem,
  toConfigQuestion,
  type ConfigQuestion,
  type PromptOverride,
} from "./promptOverrides";

const FILE: ConfigQuestion[] = [
  { id: "social-01", vertical: "social", intent: "Posts", phrasings: { a: "build me a social post designer", b: "make social graphics", c: "compare tools" } },
  { id: "video-01", vertical: "video", phrasing_a: "build me a video editor app", phrasing_b: "add video trimming", phrasing_c: "video api for my app" },
];

const override = (o: Partial<PromptOverride> & Pick<PromptOverride, "question_id" | "kind">): PromptOverride => ({
  vertical: null,
  intent: null,
  phrasing_a: null,
  phrasing_b: null,
  phrasing_c: null,
  disabled: false,
  updated_by: "jane@acme.com",
  updated_at: "2026-12-09T10:00:00Z",
  ...o,
});

test("with no edits, the file's prompts come through unchanged, flat or nested", () => {
  const out = applyPromptOverrides(FILE, [], { includeOff: false });
  assert.deepEqual(
    out.map((p) => [p.id, p.phrasing_a, p.status]),
    [
      ["social-01", "build me a social post designer", "original"],
      ["video-01", "build me a video editor app", "original"],
    ]
  );
});

test("an edit replaces only the phrasings it gives", () => {
  const [social] = applyPromptOverrides(FILE, [override({ question_id: "social-01", kind: "edit", phrasing_b: "build me an instagram post maker" })], { includeOff: true });
  assert.equal(social.status, "edited");
  assert.equal(social.phrasing_a, "build me a social post designer");
  assert.equal(social.phrasing_b, "build me an instagram post maker");
});

test("a prompt that's off leaves runs but stays for ingest and the page", () => {
  const edits = [override({ question_id: "video-01", kind: "edit", disabled: true })];
  assert.deepEqual(
    applyPromptOverrides(FILE, edits, { includeOff: false }).map((p) => p.id),
    ["social-01"]
  );
  const all = applyPromptOverrides(FILE, edits, { includeOff: true });
  assert.equal(all.find((p) => p.id === "video-01")!.status, "off");
});

test("added prompts come last, and stay the client's own once ingested", () => {
  const out = applyPromptOverrides(
    FILE,
    [
      override({ question_id: "video-custom-01", kind: "add", vertical: "video", phrasing_a: "build me a screen recorder with sharing" }),
    ],
    { includeOff: false }
  );
  assert.deepEqual(
    out.map((p) => [p.id, p.status]),
    [
      ["social-01", "original"],
      ["video-01", "original"],
      ["video-custom-01", "added"],
    ]
  );
  // After ingest the added prompt is in the questions table too; it isn't duplicated.
  const ingested = applyPromptOverrides(
    [...FILE, { id: "video-custom-01", vertical: "video", phrasing_a: "build me a screen recorder with sharing" }],
    [override({ question_id: "video-custom-01", kind: "add", vertical: "video", phrasing_a: "build me a screen recorder with sharing" })],
    { includeOff: true }
  );
  assert.deepEqual(
    ingested.map((p) => [p.id, p.status]),
    [
      ["social-01", "original"],
      ["video-01", "original"],
      ["video-custom-01", "added"],
    ]
  );
  assert.deepEqual(toConfigQuestion(out[2]), { id: "video-custom-01", vertical: "video", intent: null, phrasings: { a: "build me a screen recorder with sharing" } });
});

test("new ids take the next free number in the vertical", () => {
  assert.equal(newPromptId("video", ["video-01"]), "video-custom-01");
  assert.equal(newPromptId("video", ["video-custom-01", "video-custom-02"]), "video-custom-03");
});

test("phrasings must exist and be a sensible length", () => {
  assert.equal(phrasingProblem({}), "Write at least one phrasing.");
  assert.match(phrasingProblem({ a: "too short" })!, /at least 10/);
  assert.match(phrasingProblem({ a: "x".repeat(401) })!, /under 400/);
  assert.equal(phrasingProblem({ a: "build me a video editor app", b: "" }), null);
});

test("the fingerprint changes with the edits, not their order", () => {
  const a = override({ question_id: "a", kind: "edit", phrasing_a: "one two three four" });
  const b = override({ question_id: "b", kind: "edit", disabled: true });
  assert.equal(overridesFingerprint([a, b]), overridesFingerprint([b, a]));
  assert.notEqual(overridesFingerprint([a]), overridesFingerprint([a, b]));
  assert.equal(overridesFingerprint([]), "[]");
});

test("a prompt stays marked edited after ingest copies the new text in, and turning off alone isn't an edit", () => {
  const edit = override({ question_id: "social-01", kind: "edit", phrasing_a: "build me an instagram post maker" });
  const afterIngest = [{ ...FILE[0], phrasings: { ...FILE[0].phrasings, a: "build me an instagram post maker" } }, FILE[1]];
  assert.equal(applyPromptOverrides(afterIngest, [edit], { includeOff: true })[0].status, "edited");
  assert.equal(applyPromptOverrides(FILE, [override({ question_id: "social-01", kind: "edit", disabled: true })], { includeOff: true })[0].status, "off");
  assert.equal(applyPromptOverrides(FILE, [override({ question_id: "social-01", kind: "edit", disabled: false })], { includeOff: true })[0].status, "original");
});
