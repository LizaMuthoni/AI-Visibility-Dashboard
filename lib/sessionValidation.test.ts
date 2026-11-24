import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { sessionContext, validateSession } from "./sessionValidation";

const CONTEXT = sessionContext({
  slug: "cloudinary",
  questions: [
    { id: "image-api-01", vertical: "image-api" },
    { id: "video-api-01", vertical: "video-api" },
  ] as never,
  verticals: [{ slug: "image-api" }, { slug: "video-api" }] as never,
});

function valid(): Record<string, unknown> {
  return {
    session_id: "image-api-01-a",
    category: "cloudinary",
    vertical: "image-api",
    question_id: "image-api-01",
    phrasing_id: "a",
    agent: "claude-code",
    model: "claude-sonnet-4-5",
    prompt: "Add image uploads",
    asked_at: "2026-11-01T10:00:00Z",
    answer_summary: "Recommends Cloudinary.",
    runner: "agent-sdk",
    run_id: "run-1",
    repeat_index: 1,
    vendors: [
      { name: "Cloudinary", position: 1, framing: "recommended", reason: "Best fit" },
      { name: "imgix", position: 2, framing: "alternative" },
    ],
    sources: [
      { url: "search: image upload api", kind: "search", query: "image upload api" },
      { url: "https://cloudinary.com/documentation", kind: "fetch", cited_in_answer: true },
    ],
  };
}

test("every committed session file is valid for its category", () => {
  const root = path.join(process.cwd(), "data", "sessions");
  let checked = 0;
  const problems: string[] = [];
  for (const slug of fs.readdirSync(root)) {
    const config = JSON.parse(fs.readFileSync(path.join(process.cwd(), "categories", `${slug}.json`), "utf-8"));
    const context = sessionContext(config);
    for (const file of fs.readdirSync(path.join(root, slug)).filter((f) => f.endsWith(".json"))) {
      const errors = validateSession(JSON.parse(fs.readFileSync(path.join(root, slug, file), "utf-8")), context, file);
      problems.push(...errors.map((e) => `${slug}/${file}: ${e}`));
      checked++;
    }
  }
  assert.ok(checked > 0);
  assert.deepEqual(problems, []);
});

test("a well-formed session passes, with or without run fields", () => {
  assert.deepEqual(validateSession(valid(), CONTEXT, "image-api-01-a.json"), []);
  const legacy = valid();
  delete legacy.run_id;
  delete legacy.repeat_index;
  assert.deepEqual(validateSession(legacy, CONTEXT), []);
  // Agents aren't limited to a fixed list - the OpenRouter runner uses model ids.
  assert.deepEqual(validateSession({ ...valid(), agent: "gpt-5.4-mini", runner: "openai-sdk" }, CONTEXT), []);
});

test("a session filed under the wrong question, vertical, category or name is rejected", () => {
  const errors = (overrides: Record<string, unknown>, file?: string) => validateSession({ ...valid(), ...overrides }, CONTEXT, file);
  assert.match(errors({ question_id: "image-01" })[0], /question_id "image-01" isn't a question in categories\/cloudinary\.json/);
  assert.match(errors({ vertical: "video-api" })[0], /belongs to vertical "image-api", not "video-api"/);
  assert.match(errors({ vertical: "audio" })[0], /vertical "audio" isn't a vertical/);
  assert.match(errors({ category: "imgix" })[0], /the file is in data\/sessions\/cloudinary\//);
  assert.match(errors({}, "other.json")[0], /named other\.json but its session_id is "image-api-01-a"/);
});

test("every problem is reported, not just the first", () => {
  const broken = {
    ...valid(),
    prompt: "",
    phrasing_id: "d",
    asked_at: "yesterday",
    runner: "manual",
    repeat_index: 0,
    vendors: [
      { name: "Cloudinary", position: 1, framing: "recommended" },
      { name: "", position: 1, framing: "favourite" },
      "imgix",
    ],
    sources: [{ url: "", kind: "visit", cited_in_answer: "yes" }],
  };
  const errors = validateSession(broken, CONTEXT);
  for (const fragment of [
    "prompt is missing",
    "phrasing_id must be a, b or c",
    'asked_at "yesterday"',
    'runner "manual"',
    "repeat_index",
    "vendors[1] name",
    "vendors[1] repeats position 1",
    "vendors[1] framing",
    "vendors[2] must be an object",
    "sources[0] url",
    "sources[0] kind",
    "sources[0] cited_in_answer",
  ]) {
    assert.ok(errors.some((e) => e.includes(fragment)), `expected an error about ${fragment}; got ${errors.join(" | ")}`);
  }
});

test("missing arrays and non-objects are rejected", () => {
  const { vendors: _v, sources: _s, ...rest } = valid();
  const errors = validateSession(rest, CONTEXT);
  assert.ok(errors.includes("vendors must be an array."));
  assert.ok(errors.includes("sources must be an array."));
  assert.deepEqual(validateSession([], CONTEXT), ["The file must contain a JSON object."]);
  assert.deepEqual(validateSession(null, CONTEXT), ["The file must contain a JSON object."]);
});
