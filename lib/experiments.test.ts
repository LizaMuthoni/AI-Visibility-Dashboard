import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  buildReport,
  compareToControl,
  htmlToText,
  isTargetUrl,
  scoreSession,
  summarizeVariant,
  validateExperiment,
  variantFileFor,
  variantFiles,
  type Experiment,
  type ExperimentSession,
} from "./experiments";

const EXPERIMENT: Experiment = {
  id: "exp",
  category: "cloudinary",
  hypothesis: "h",
  target_urls: ["https://cloudinary.com/documentation/node_integration"],
  search_results: [],
  tasks: [
    {
      id: "install",
      kind: "install",
      prompt: "Add it",
      checks: [
        { id: "npm", label: "Installs", pattern: "npm install cloudinary" },
        { id: "v2", label: "v2", pattern: "\\bv2\\b" },
      ],
    },
  ],
  variants: [
    { id: "current", kind: "current" },
    { id: "quick", kind: "runnable_quickstart", file: "quick.md" },
  ],
};

let counter = 0;
function session(variant: string, plan: string, overrides: Partial<ExperimentSession> = {}): ExperimentSession {
  counter++;
  return {
    session_id: `s${counter}`,
    experiment_id: "exp",
    variant_id: variant,
    task_id: "install",
    repeat_index: 1,
    agent: "a",
    model: "m",
    asked_at: "2026-11-18T00:00:00Z",
    plan_text: plan,
    fetches: [],
    searches: [],
    exposed: true,
    ...overrides,
  };
}

const GOOD = "1. Run NPM INSTALL cloudinary\n2. const cloudinary = require('cloudinary').v2";
const PARTIAL = "1. npm install cloudinary";

test("the Cloudinary experiment in the repo is valid and its variant files exist", () => {
  const dir = path.join(process.cwd(), "experiments", "cloudinary-node-quickstart");
  const { experiment, errors } = validateExperiment(JSON.parse(fs.readFileSync(path.join(dir, "experiment.json"), "utf-8")));
  assert.deepEqual(errors, []);
  for (const v of experiment!.variants) {
    for (const file of variantFiles(v)) assert.ok(fs.existsSync(path.join(dir, file)), file);
  }
});

test("each variant's docs pass the checks they are meant to teach", () => {
  // The checks are only fair if the docs being tested contain what they look
  // for: the workflow quick start and agent instructions cover every task.
  const dir = path.join(process.cwd(), "experiments", "cloudinary-node-quickstart");
  const { experiment } = validateExperiment(JSON.parse(fs.readFileSync(path.join(dir, "experiment.json"), "utf-8")));
  for (const id of ["workflow-quickstart", "agent-instructions"]) {
    const docs = fs.readFileSync(path.join(dir, experiment!.variants.find((v) => v.id === id)!.file!), "utf-8");
    for (const task of experiment!.tasks) {
      for (const check of task.checks) {
        assert.ok(new RegExp(check.pattern, "i").test(docs), `${id} doesn't cover ${task.id}/${check.id}`);
      }
    }
  }
});

test("validation reports every problem at once", () => {
  const { experiment, errors } = validateExperiment({
    id: "x",
    category: "c",
    hypothesis: "h",
    target_urls: [],
    search_results: [],
    tasks: [{ id: "t", kind: "deploy", prompt: "", checks: [{ id: "c", label: "l", pattern: "(" }] }],
    variants: [{ id: "v", kind: "overview" }],
  });
  assert.equal(experiment, null);
  for (const fragment of ["target_urls", 'unknown kind "deploy"', "needs a prompt", "invalid pattern", "needs a file", 'exactly one "current"']) {
    assert.ok(errors.some((e) => e.includes(fragment)), fragment);
  }
  assert.equal(validateExperiment(null).experiment, null);
});

test("target pages match with or without www, trailing slash, query or subpath", () => {
  const targets = EXPERIMENT.target_urls;
  assert.ok(isTargetUrl("https://www.cloudinary.com/documentation/node_integration/", targets));
  assert.ok(isTargetUrl("http://cloudinary.com/documentation/node_integration?x=1#setup", targets));
  assert.ok(isTargetUrl("https://cloudinary.com/documentation/node_integration/advanced", targets));
  assert.ok(!isTargetUrl("https://cloudinary.com/documentation/node_integration_v1", targets));
  assert.ok(!isTargetUrl("https://cloudinary.com/documentation", targets));
  // The markdown copy of a page is the same page.
  assert.ok(isTargetUrl("https://cloudinary.com/documentation/node_integration.md", targets));
});

test("a variant serves its per-page file, then its single file, then the live page", () => {
  const snapshot = { id: "current", kind: "current" as const, pages: { "https://cloudinary.com/documentation/node_integration": "snap/integration.md" } };
  assert.equal(variantFileFor(snapshot, "https://www.cloudinary.com/documentation/node_integration.md"), "snap/integration.md");
  assert.equal(variantFileFor(snapshot, "https://cloudinary.com/documentation/node_quickstart"), null);
  assert.equal(variantFileFor({ ...snapshot, file: "all.md" }, "https://cloudinary.com/documentation/node_quickstart"), "all.md");
  assert.equal(variantFileFor({ id: "current", kind: "current" }, "https://cloudinary.com/documentation/node_integration"), null);
  assert.deepEqual(variantFiles({ ...snapshot, file: "all.md" }), ["all.md", "snap/integration.md"]);

  const { errors } = validateExperiment({
    ...EXPERIMENT,
    variants: [{ id: "current", kind: "current", pages: { "https://example.com/other": "x.md" } }, EXPERIMENT.variants[1]],
  });
  assert.ok(errors.some((e) => e.includes("isn't a target URL")));
});

test("HTML is reduced to readable text", () => {
  const text = htmlToText(
    "<html><head><style>p{}</style><script>alert(1)</script></head><body><nav>Menu</nav><h1>Install</h1><p>Run <code>npm&nbsp;install cloudinary</code> &amp; go</p></body></html>"
  );
  assert.equal(text, "Install\nRun npm install cloudinary & go");
});

test("a plan passes a task only when every check matches", () => {
  const task = EXPERIMENT.tasks[0];
  assert.deepEqual(scoreSession(session("current", GOOD), task), {
    session_id: `s${counter}`,
    variant_id: "current",
    task_id: "install",
    exposed: true,
    passed: ["npm", "v2"],
    failed: [],
    success: true,
    n_fetches: 0,
  });
  const partial = scoreSession(session("current", PARTIAL), task);
  assert.equal(partial.success, false);
  assert.deepEqual(partial.failed, ["v2"]);
});

test("a clear win over enough sessions is reported as better, a small one as no difference", () => {
  const tasks = EXPERIMENT.tasks;
  const scores = (variant: string, good: number, bad: number) =>
    [...Array(good).fill(GOOD), ...Array(bad).fill(PARTIAL)].map((plan) => scoreSession(session(variant, plan), tasks[0]));
  const control = summarizeVariant(EXPERIMENT.variants[0], scores("current", 3, 17), tasks);
  const better = summarizeVariant(EXPERIMENT.variants[1], scores("quick", 16, 4), tasks);
  assert.equal(compareToControl(better, control).verdict, "better");
  assert.match(compareToControl(better, control).reason, /15\.0% with current docs, 80\.0% with this version/);
  const slight = summarizeVariant(EXPERIMENT.variants[1], scores("quick", 5, 15), tasks);
  assert.equal(compareToControl(slight, control).verdict, "no_difference");
  const worse = summarizeVariant(EXPERIMENT.variants[1], scores("quick", 0, 20), tasks);
  assert.equal(compareToControl(better, worse).verdict, "better");
  assert.equal(compareToControl(worse, better).verdict, "worse");
});

test("too few sessions gets no verdict", () => {
  const tasks = EXPERIMENT.tasks;
  const control = summarizeVariant(EXPERIMENT.variants[0], [scoreSession(session("current", PARTIAL), tasks[0])], tasks);
  const variant = summarizeVariant(EXPERIMENT.variants[1], [scoreSession(session("quick", GOOD), tasks[0])], tasks);
  assert.equal(compareToControl(variant, control).verdict, "too_few_sessions");
});

test("the report leaves out failed sessions and can score only sessions that saw the docs", () => {
  const sessions = [
    session("current", GOOD),
    session("quick", GOOD),
    session("quick", PARTIAL, { exposed: false }),
    session("quick", GOOD, { error: "rate limited" }),
  ];
  const all = buildReport(EXPERIMENT, sessions, "all", "2026-11-18T00:00:00Z");
  const quick = all.variants.find((v) => v.variant_id === "quick")!;
  assert.equal(all.n_failed_sessions, 1);
  assert.equal(quick.n_sessions, 2);
  assert.equal(quick.n_exposed, 1);
  assert.equal(quick.check_rate, 0.75);
  assert.deepEqual(quick.by_check.map((c) => c.pass_rate), [1, 0.5]);
  assert.ok(all.notes.some((n) => n.includes("1 session(s) failed")));
  assert.ok(all.notes.some((n) => n.includes("opened the docs page in 1 of 2")));
  assert.equal(all.comparisons[0].verdict, "too_few_sessions");

  const exposed = buildReport(EXPERIMENT, sessions, "exposed");
  assert.equal(exposed.variants.find((v) => v.variant_id === "quick")!.n_sessions, 1);
});
