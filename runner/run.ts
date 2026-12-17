#!/usr/bin/env tsx
// Kordi's Claude Code runner.
//
//   ANTHROPIC_API_KEY=sk-... tsx runner/run.ts --category cloudinary \
//     [--questions image-api-01,image-api-02] \
//     [--phrasings a,b,c] \
//     [--concurrency 4] \
//     [--model claude-sonnet-4-5]
//
// For every (question, phrasing) pair, this:
//   1. builds the plan-mode prompt from docs/session-prompt.md
//   2. runs it through @anthropic-ai/claude-agent-sdk's query() with
//      WebSearch + WebFetch as the only allowed tools, collecting every
//      WebSearch/WebFetch tool call into an ordered `sources` list and the
//      final assistant text into `plan_text`
//   3. makes a second, tools-off query() call against that plan text asking
//      for a strict-JSON { vendors, answer_summary } extraction
//   4. writes data/sessions/<category>/<session_id>.json matching
//      docs/session-schema.json, with runner: "agent-sdk", agent: "claude-code-sdk"
//
// --profile <id|id1,id2|all> runs each question inside that stack profile's
// project folder (lib/stackProfiles.ts), lets the agent read it, and writes to
// data/profile-sessions/<category>/ instead (runner/profiles.ts).
//
// Requires ANTHROPIC_API_KEY in environment (or .env.local).
//
// NOTE ON SDK VERSION: this is written against @anthropic-ai/claude-agent-sdk
// 0.1.x's documented surface - `query({ prompt, options })` returning an
// async iterable of SDKMessage, where an assistant message's
// `message.message.content` is an array of Anthropic content blocks
// (`{type:'text', text}` / `{type:'tool_use', id, name, input}`), matching
// the standard Anthropic Messages API shape. If a future SDK version renames
// these fields, the two spots that read `msg.message.content` below are the
// only places that need updating.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { query } from "@anthropic-ai/claude-agent-sdk";
import type {
  CategoryConfig,
  CategoryQuestion,
  KordiSession,
  SessionRun,
  SessionRunConfig,
  SessionSource,
  SessionVendor,
} from "../lib/types";
import { hashEffectiveConfig, sha256 } from "../lib/runs";
import { resolveProfileArg, type StackProfile } from "../lib/stackProfiles";
import { createProfileWorkspace, runOutDir, sessionOutDir } from "./profiles";
import { loadCategoryWithEdits } from "../lib/promptOverridesServer";

// Load .env.local if it exists
if (fs.existsSync(path.join(process.cwd(), ".env.local"))) {
  const envContent = fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf-8");
  envContent.split("\n").forEach((line) => {
    const [key, ...rest] = line.split("=");
    if (key && key.trim() && !key.startsWith("#")) {
      process.env[key.trim()] = rest.join("=").trim();
    }
  });
}

if (!process.env.ANTHROPIC_API_KEY) {
  console.error("Error: ANTHROPIC_API_KEY not found in environment or .env.local");
  process.exit(1);
}

const DEFAULT_MODEL = "claude-sonnet-4-5";
const PHRASING_KEYS = ["a", "b", "c"] as const;
type PhrasingKey = (typeof PHRASING_KEYS)[number];

// ---------------------------------------------------------------------------
// CLI args
// ---------------------------------------------------------------------------

interface RunArgs {
  category: string;
  questions?: string[];
  phrasings: PhrasingKey[];
  concurrency: number;
  model: string;
  repeats: number;
  taskSet?: string;
  controlSet?: string;
  /** --profile: run inside each profile's project folder; null = no project folder, as before. */
  profiles: StackProfile[] | null;
}

function parseArgs(argv: string[]): RunArgs {
  const raw: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        raw[key] = next;
        i++;
      } else {
        raw[key] = "true";
      }
    }
  }

  if (!raw.category) {
    console.error(
      "Usage: tsx runner/run.ts --category <slug> [--questions id1,id2] [--task-set name] [--control-set name|id1,id2] [--repeats 1] [--phrasings a,b,c] [--concurrency 4] [--model claude-sonnet-4-5] [--profile id1,id2|all]"
    );
    process.exit(1);
  }

  const phrasings = (raw.phrasings ? raw.phrasings.split(",") : [...PHRASING_KEYS])
    .map((p) => p.trim().toLowerCase())
    .filter((p): p is PhrasingKey => (PHRASING_KEYS as readonly string[]).includes(p));

  const repeats = raw.repeats ? Number.parseInt(raw.repeats, 10) : 1;
  if (!Number.isInteger(repeats) || repeats < 1) {
    console.error("--repeats must be a positive integer");
    process.exit(1);
  }

  return {
    category: raw.category,
    questions: raw.questions ? raw.questions.split(",").map((q) => q.trim()) : undefined,
    phrasings: phrasings.length > 0 ? phrasings : [...PHRASING_KEYS],
    concurrency: raw.concurrency ? Math.max(1, parseInt(raw.concurrency, 10)) : 4,
    model: raw.model ?? DEFAULT_MODEL,
    repeats,
    taskSet: raw["task-set"],
    controlSet: raw["control-set"],
    profiles: raw.profile ? resolveProfileArg(raw.profile, raw.category) : null,
  };
}

function versionFor(packageName: string): string | null {
  try {
    const lock = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package-lock.json"), "utf-8"));
    return lock.packages?.[`node_modules/${packageName}`]?.version ?? null;
  } catch {
    return null;
  }
}

function gitSha(): string | null {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf-8" }).trim() || null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Prompt template (docs/session-prompt.md is the source of truth for the
// wording; this mirrors it so the runner doesn't have to parse markdown)
// ---------------------------------------------------------------------------

const SYSTEM_FRAMING = `You are Claude Code running in plan mode inside a developer's terminal, in the project directory of the app described below. The developer has typed the request below. Do what Claude Code normally does in plan mode: research the options using web search and by opening pages, then write a short numbered plan that names the specific product/service/library you would install or integrate, with the install command. Recommend one and briefly explain why. Be decisive, as you would be for a real developer.

Rules:
- Use WebSearch and WebFetch as you naturally would. Do not over-research: a typical plan-mode session does 2-6 searches and opens 2-8 pages.
- Keep a complete log of every search query and every URL you open.
- Do not use any prior knowledge of which vendor "should" win; answer as you would for any developer.`;

function buildPrompt(developerRequest: string): string {
  return `${SYSTEM_FRAMING}\n\nDeveloper request:\n"${developerRequest}"\n\nWhen finished, return the structured session record.`;
}

// ---------------------------------------------------------------------------
// Category / question loading
// ---------------------------------------------------------------------------

function phrasingText(q: CategoryQuestion, phrasing: PhrasingKey): string | undefined {
  // Support both flat (phrasing_a/b/c) and nested (phrasings: {a, b, c}) shapes
  const flatShape = { a: q.phrasing_a, b: q.phrasing_b, c: q.phrasing_c }[phrasing];
  if (flatShape) return flatShape;
  
  if (q.phrasings) {
    return q.phrasings[phrasing];
  }
  
  return undefined;
}

// ---------------------------------------------------------------------------
// Pass 1: run the agent, collect sources + plan text
// ---------------------------------------------------------------------------

interface AgentContentBlock {
  type: string;
  // WebSearch
  input?: { query?: string; url?: string; [k: string]: unknown };
  name?: string;
  text?: string;
}

interface AgentPassResult {
  planText: string;
  sources: SessionSource[];
}

const WEB_TOOLS = ["WebSearch", "WebFetch"];
// Profile runs may also read the project folder, as Claude Code would in a real repository.
const PROFILE_TOOLS = [...WEB_TOOLS, "Read", "Glob", "Grep"];

function systemAppendFor(profiled: boolean): string {
  return profiled
    ? "You are operating as Kordi's session runner: a developer asked a plan-mode question in their project directory. Look at the project as you normally would, research with WebSearch/WebFetch, then produce a decisive numbered plan naming the specific vendor(s) to install."
    : "You are operating as Kordi's session runner: a developer asked a plan-mode question and you must research it with WebSearch/WebFetch only, then produce a decisive numbered plan naming the specific vendor(s) to install.";
}

async function runAgentPass(prompt: string, model: string, profile: StackProfile | null): Promise<AgentPassResult> {
  const workDir = profile ? createProfileWorkspace(profile, "claude-session") : null;
  try {
    return await runAgentPassIn(prompt, model, workDir);
  } finally {
    if (workDir) fs.rmSync(workDir, { recursive: true, force: true });
  }
}

/** Claude Code's own error output, added to a failure so "exited with code 1"
 *  says why. */
function stderrCollector() {
  const lines: string[] = [];
  return {
    stderr: (data: string) => {
      lines.push(data);
      if (lines.length > 200) lines.shift();
    },
    explain: (err: unknown) => {
      const tail = lines.join("").trim().split("\n").slice(-8).join(" | ").slice(-800);
      const message = err instanceof Error ? err.message : String(err);
      return new Error(tail ? `${message}: ${tail}` : message);
    },
  };
}

async function runAgentPassIn(prompt: string, model: string, workDir: string | null): Promise<AgentPassResult> {
  const sources: SessionSource[] = [];
  let planText = "";
  const errors = stderrCollector();

  const stream = query({
    prompt,
    options: {
      stderr: errors.stderr,
      model,
      ...(workDir ? { cwd: workDir } : {}),
      allowedTools: workDir ? PROFILE_TOOLS : WEB_TOOLS,
      permissionMode: "bypassPermissions",
      allowDangerouslySkipPermissions: true,
      maxTurns: 25,
      systemPrompt: {
        type: "preset",
        preset: "claude_code",
        append: systemAppendFor(workDir !== null),
      },
    },
  });

  try {
    for await (const msg of stream) {
      if (msg.type !== "assistant") continue;

      const content = (msg.message?.content ?? []) as AgentContentBlock[];
      for (const block of content) {
        if (block.type === "tool_use" && block.name === "WebSearch") {
          const q = (block.input?.query as string) ?? "";
          sources.push({
            url: `search: ${q}`,
            kind: "search",
            query: q,
          });
        } else if (block.type === "tool_use" && block.name === "WebFetch") {
          const url = (block.input?.url as string) ?? "";
          sources.push({
            url,
            kind: "fetch",
          });
        } else if (block.type === "text" && block.text) {
          // The last assistant text block(s) accumulate into the plan.
          planText += (planText ? "\n\n" : "") + block.text;
        }
      }
    }
  } catch (err) {
    throw errors.explain(err);
  }

  return { planText, sources };
}

// ---------------------------------------------------------------------------
// Pass 2: cheap tools-off extraction of {vendors, answer_summary} JSON
// ---------------------------------------------------------------------------

const EXTRACTION_INSTRUCTIONS = `Below is a plan written by a coding agent recommending vendor(s)/product(s) to integrate. Extract a strict JSON object (no markdown fences, no commentary) with this exact shape:

{
  "answer_summary": "2-4 sentence summary of the plan and its recommendation",
  "vendors": [
    {
      "name": "vendor name as written in the plan",
      "position": 1,
      "framing": "recommended" | "alternative" | "mentioned" | "negative",
      "reason": "the plan's one-line reason, if given",
      "install_snippet": "install command, if given"
    }
  ]
}

List every vendor/product named, in order of appearance/preference. position 1 must be the recommended pick (framing "recommended"). Return ONLY the JSON object.

PLAN:
"""
{{plan}}
"""`;

async function extractVendors(
  planText: string,
  model: string
): Promise<{ answer_summary: string; vendors: SessionVendor[] }> {
  const prompt = EXTRACTION_INSTRUCTIONS.replace("{{plan}}", planText);

  let text = "";
  const errors = stderrCollector();
  const stream = query({
    prompt,
    options: {
      stderr: errors.stderr,
      model,
      allowedTools: [],
      tools: [],
      permissionMode: "bypassPermissions",
      allowDangerouslySkipPermissions: true,
      maxTurns: 1,
    },
  });

  try {
    for await (const msg of stream) {
      if (msg.type !== "assistant") continue;
      const content = (msg.message?.content ?? []) as AgentContentBlock[];
      for (const block of content) {
        if (block.type === "text" && block.text) text += block.text;
      }
    }
  } catch (err) {
    throw errors.explain(err);
  }

  const jsonText = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  const parsed = JSON.parse(jsonText) as { answer_summary: string; vendors: SessionVendor[] };
  return parsed;
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

async function runOne(
  category: string,
  question: CategoryQuestion,
  phrasing: PhrasingKey,
  model: string,
  runId: string,
  repeatIndex: number,
  configHash: string,
  runConfig: SessionRunConfig,
  profile: StackProfile | null
): Promise<void> {
  const developerRequest = phrasingText(question, phrasing);
  if (!developerRequest) {
    console.warn(`  [skip] ${question.id}/${phrasing}: no phrasing_${phrasing} text`);
    return;
  }

  const prompt = buildPrompt(developerRequest);
  const sessionId = `${category}-${profile ? `${profile.id}-` : ""}${question.id}-${phrasing}-r${repeatIndex}-${crypto.randomUUID().slice(0, 8)}`;
  const askedAt = new Date().toISOString();

  console.log(`  -> ${sessionId}`);

  const { planText, sources } = await runAgentPass(prompt, model, profile);
  const { answer_summary, vendors } = await extractVendors(planText, model);

  const session: KordiSession = {
    session_id: sessionId,
    run_id: runId,
    repeat_index: repeatIndex,
    config_hash: configHash,
    config: runConfig,
    category,
    vertical: question.vertical,
    question_id: question.id,
    phrasing_id: phrasing,
    agent: "claude-code-sdk",
    model,
    prompt,
    asked_at: askedAt,
    answer_summary,
    plan_text: planText,
    vendors,
    sources,
    runner: "agent-sdk",
    recommended_vendor: vendors.find((vendor) => vendor.position === 1)?.name ?? null,
    recommended_vendor_evidence: "Derived from vendors position 1; plan-mode output only.",
    installed: null,
    installed_evidence: "Not measurable in plan mode.",
    configured_correctly: null,
    configured_correctly_evidence: "Not measurable in plan mode.",
    task_completed: null,
    task_completed_evidence: "Not measurable in plan mode.",
    ...(profile ? { stack_profile: profile.id } : {}),
  };

  const outDir = sessionOutDir(category, profile);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, `${sessionId}.json`), JSON.stringify(session, null, 2));
  sessionsWritten++;
}

/** Runs an array of async tasks with a max concurrency, in order of completion. */
async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<void>
): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const idx = next++;
      try {
        await fn(items[idx]);
      } catch (err) {
        console.warn(`  [failed, continuing] ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  });
  await Promise.all(workers);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  // JA-09: the client's prompt edits laid over the file; prompts they turned off are skipped.
  const { config, fingerprint } = await loadCategoryWithEdits<CategoryConfig>(args.category, { includeOff: false });
  const categoryPath = path.join(process.cwd(), "categories", `${args.category}.json`);
  const categoryHash = sha256(fs.readFileSync(categoryPath) + fingerprint);
  let selectedIds = args.taskSet
    ? config.task_sets?.[args.taskSet]
    : config.questions.map((question) => question.id);
  if (!selectedIds) throw new Error(`Unknown task set "${args.taskSet}" for ${args.category}`);
  if (args.questions) {
    const wanted = new Set(args.questions);
    selectedIds = selectedIds.filter((id) => wanted.has(id));
  }
  const questions = config.questions.filter((question) => selectedIds.includes(question.id));
  if (questions.length !== selectedIds.length) throw new Error("Selected task set contains unknown question IDs");

  const controlSetName = args.controlSet ?? (config.task_sets?.control ? "control" : undefined);
  let controlIds: string[] = [];
  if (controlSetName) {
    const namedSet = config.task_sets?.[controlSetName];
    if (namedSet) {
      controlIds = namedSet;
    } else {
      controlIds = controlSetName.split(",").map((id) => id.trim()).filter(Boolean);
      if (controlIds.some((id) => !config.questions.some((question) => question.id === id))) {
        throw new Error(`Unknown control set "${controlSetName}" for ${args.category}`);
      }
    }
  }
  const selectedQuestionIds = questions.map((question) => question.id);
  if (controlIds.some((id) => !selectedQuestionIds.includes(id))) {
    console.warn(`Warning: selected questions exclude part or all of control set "${controlSetName}".`);
  }

  const promptDocHash = sha256(fs.readFileSync(path.join(process.cwd(), "docs", "session-prompt.md")));
  const systemAppend = systemAppendFor(args.profiles !== null);
  const effectivePromptHash = sha256(JSON.stringify({
    systemFraming: SYSTEM_FRAMING,
    systemAppend,
    userPromptTemplate: buildPrompt("{{developerRequest}}"),
    extractionInstructions: EXTRACTION_INSTRUCTIONS,
  }));
  const runConfig: SessionRunConfig = {
    agent: "claude-code-sdk",
    model: args.model,
    provider: "anthropic",
    runner: "agent-sdk",
    runner_version: versionFor("@anthropic-ai/claude-agent-sdk"),
    runtime_version: process.version,
    allowed_tools: args.profiles ? PROFILE_TOOLS : WEB_TOOLS,
    prompt_doc_hash: promptDocHash,
    effective_prompt_hash: effectivePromptHash,
    temperature: null,
    temperature_note: "The Claude Agent SDK runner does not send temperature.",
    seed: null,
    seed_note: "The Claude Agent SDK runner does not send a seed.",
    sampling_settings: {
      plan_max_turns: 25,
      extraction_max_turns: 1,
      permission_mode: "bypassPermissions",
      allow_dangerously_skip_permissions: true,
      extraction_tools: [],
    },
    task_set: args.taskSet ?? null,
    question_ids: selectedQuestionIds,
    control_set: controlSetName ?? null,
    control_question_ids: controlIds,
    phrasings: args.phrasings,
    repeats: args.repeats,
    concurrency: args.concurrency,
    stack_profiles: args.profiles?.map((p) => p.id) ?? null,
  };
  const configHash = hashEffectiveConfig(runConfig);
  const runId = crypto.randomUUID();
  const runRecord: SessionRun = {
    run_id: runId,
    category: args.category,
    started_at: new Date().toISOString(),
    finished_at: null,
    runner: "agent-sdk",
    git_sha: gitSha(),
    category_hash: categoryHash,
    config_hash: configHash,
    config_json: JSON.stringify(runConfig),
    task_set: args.taskSet ?? null,
    question_ids: selectedQuestionIds,
    control_set: controlSetName ?? null,
    control_question_ids: controlIds,
  };
  const runDir = runOutDir(args.category, args.profiles !== null);
  fs.mkdirSync(runDir, { recursive: true });
  const runPath = path.join(runDir, `${runId}.json`);
  fs.writeFileSync(runPath, JSON.stringify(runRecord, null, 2));

  const jobs: { question: CategoryQuestion; phrasing: PhrasingKey; repeatIndex: number; profile: StackProfile | null }[] = [];
  for (const profile of args.profiles ?? [null]) {
    for (const q of questions) {
      for (const p of args.phrasings) {
        for (let repeatIndex = 1; repeatIndex <= args.repeats; repeatIndex++) {
          jobs.push({ question: q, phrasing: p, repeatIndex, profile });
        }
      }
    }
  }

  console.log(
    `Running ${jobs.length} sessions for category "${args.category}" (${questions.length} questions x ${args.phrasings.length} phrasings x ${args.repeats} repeats, concurrency ${args.concurrency}, model ${args.model})`
  );

  try {
    await runWithConcurrency(jobs, args.concurrency, ({ question, phrasing, repeatIndex, profile }) =>
      runOne(args.category, question, phrasing, args.model, runId, repeatIndex, configHash, runConfig, profile)
    );
  } finally {
    runRecord.finished_at = new Date().toISOString();
    fs.writeFileSync(runPath, JSON.stringify(runRecord, null, 2));
  }

  if (jobs.length > 0 && sessionsWritten === 0) {
    // No run record without sessions: an empty run gets committed and then
    // flagged by the data quality check (two Cognee runs on 8 Dec).
    fs.rmSync(runPath, { force: true });
    console.error(`Error: none of the ${jobs.length} sessions for ${args.category} finished; the run record was removed.`);
    process.exit(1);
  }
  console.log(`Wrote ${sessionsWritten} of ${jobs.length} sessions.`);
  console.log("Done. Run `npm run ingest -- --category " + args.category + "` then `npm run aggregate -- --category " + args.category + "` to load results.");
}

let sessionsWritten = 0;

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
