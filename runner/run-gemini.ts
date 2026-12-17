#!/usr/bin/env tsx
// Kordi's Gemini runner: drives the real Google Gemini CLI headlessly in plan
// (read-only) mode with its own google_web_search / web_fetch tools, in an
// empty scratch directory, so the session reflects what Gemini CLI itself
// recommends.
//
//   tsx runner/run-gemini.ts --category canva \
//     [--questions api-integration-01] [--phrasings a,b,c] [--repeats 1] \
//     [--concurrency 2] [--model <gemini model id>]
//
// Needs GEMINI_API_KEY (used by the CLI) and OPENAI_API_KEY (the same
// tools-off vendor extraction call the Codex runner uses). Writes
// data/sessions/<category>/*.json tagged agent "gemini-cli", runner "gemini-cli".
//
// --profile <id|id1,id2|all> runs each question inside that stack profile's
// project folder (lib/stackProfiles.ts) instead of an empty one, and writes to
// data/profile-sessions/<category>/ instead (runner/profiles.ts).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import OpenAI from "openai";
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

if (fs.existsSync(path.join(process.cwd(), ".env.local"))) {
  for (const line of fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf-8").split("\n")) {
    const [key, ...rest] = line.split("=");
    if (key && key.trim() && !key.startsWith("#")) process.env[key.trim()] = rest.join("=").trim().replace(/^"|"$/g, "");
  }
}

for (const name of ["GEMINI_API_KEY", "OPENAI_API_KEY"]) {
  if (!process.env[name]) {
    console.error(`Error: ${name} not found in environment or .env.local`);
    process.exit(1);
  }
}

const GEMINI_PACKAGE = "@google/gemini-cli@0.70.0";
const GEMINI_VERSION = GEMINI_PACKAGE.split("@").pop() ?? null;
const EXTRACTION_MODEL = "gpt-5.4-mini";
const SESSION_TIMEOUT_MS = 6 * 60 * 1000;
const PHRASING_KEYS = ["a", "b", "c"] as const;
type PhrasingKey = (typeof PHRASING_KEYS)[number];

interface RunArgs {
  category: string;
  questions?: string[];
  phrasings: PhrasingKey[];
  concurrency: number;
  model: string | null;
  repeats: number;
  /** --profile: run inside each profile's project folder; null = the usual empty folder. */
  profiles: StackProfile[] | null;
}

function parseArgs(argv: string[]): RunArgs {
  const raw: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) continue;
    const key = argv[i].slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      raw[key] = next;
      i++;
    } else {
      raw[key] = "true";
    }
  }
  if (!raw.category) {
    console.error("Usage: tsx runner/run-gemini.ts --category <slug> [--questions id1,id2] [--phrasings a,b,c] [--repeats 1] [--concurrency 2] [--model id] [--profile id1,id2|all]");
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
    concurrency: raw.concurrency ? Math.max(1, parseInt(raw.concurrency, 10)) : 2,
    model: raw.model ?? null,
    repeats,
    profiles: raw.profile ? resolveProfileArg(raw.profile, raw.category) : null,
  };
}

function gitSha(): string | null {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf-8" }).trim() || null;
  } catch {
    return null;
  }
}

const SYSTEM_FRAMING = `You are Gemini CLI running in a developer's terminal, in the project directory of the app described below. The developer has typed the request below. Research the options using web search and by opening pages, then write a short numbered plan that names the specific product/service/library you would install or integrate, with the install command. Recommend one and briefly explain why. Be decisive, as you would be for a real developer. Do not edit files or run commands: this is a planning session, and your final reply must contain the plan itself.`;

function buildPrompt(developerRequest: string): string {
  return `${SYSTEM_FRAMING}\n\nDeveloper request:\n"${developerRequest}"`;
}

function phrasingText(q: CategoryQuestion, phrasing: PhrasingKey): string | undefined {
  return { a: q.phrasing_a, b: q.phrasing_b, c: q.phrasing_c }[phrasing] ?? q.phrasings?.[phrasing];
}

interface GeminiResult {
  planText: string;
  sources: SessionSource[];
  models: string[];
  stats: Record<string, unknown> | null;
}

const URL_PATTERN = /https?:\/\/[^\s)\]>"'\\]+/g;
const cleanUrl = (u: string) => u.replace(/[.,;]+$/, "");

/** Runs one headless `gemini` session in a fresh empty directory and parses its stream-json events. */
async function runGemini(prompt: string, model: string | null, profile: StackProfile | null): Promise<GeminiResult> {
  const workDir = profile ? createProfileWorkspace(profile, "gemini-session") : fs.mkdtempSync(path.join(os.tmpdir(), "gemini-session-"));
  const args = ["-y", GEMINI_PACKAGE, "--approval-mode", "plan", "-o", "stream-json", "-p", '"Follow the request on stdin."'];
  if (model) args.push("-m", model);

  try {
    const stdout = await new Promise<string>((resolve, reject) => {
      const child = spawn("npx", args, {
        cwd: workDir,
        shell: true,
        env: { ...process.env, GEMINI_CLI_TRUST_WORKSPACE: "true" },
      });
      let out = "";
      let err = "";
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error(`gemini timed out after ${SESSION_TIMEOUT_MS / 1000}s`));
      }, SESSION_TIMEOUT_MS);
      child.stdout.on("data", (d) => (out += d));
      child.stderr.on("data", (d) => (err += d));
      child.on("error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (code === 0) resolve(out);
        else reject(new Error(`gemini exited ${code}: ${err.slice(-300)}`));
      });
      child.stdin.end(prompt);
    });

    const sources: SessionSource[] = [];
    let current = "";
    let models: string[] = [];
    let stats: Record<string, unknown> | null = null;
    for (const line of stdout.split("\n")) {
      if (!line.trim().startsWith("{")) continue;
      let event: any;
      try {
        event = JSON.parse(line);
      } catch {
        continue;
      }
      if (event.type === "tool_use") {
        current = "";
        if (event.tool_name === "google_web_search") {
          const q = String(event.parameters?.query ?? "");
          if (q) sources.push({ url: `search: ${q}`, kind: "search", query: q });
        } else if (event.tool_name === "web_fetch") {
          const urls = new Set((JSON.stringify(event.parameters ?? {}).match(URL_PATTERN) ?? []).map(cleanUrl));
          for (const url of urls) sources.push({ url, kind: "fetch" });
        }
      } else if (event.type === "message" && event.role === "assistant" && event.content) {
        current += event.content;
      } else if (event.type === "result") {
        if (event.status !== "success") throw new Error(`gemini reported a failure: ${JSON.stringify(event).slice(0, 300)}`);
        stats = event.stats ?? null;
        models = Object.keys((event.stats?.models as Record<string, unknown> | undefined) ?? {});
      }
    }

    const planText = current.trim();
    if (!planText) throw new Error("gemini produced no final message");

    // Cited URLs in the plan that were not opened via web_fetch.
    const opened = new Set(sources.filter((s) => s.kind === "fetch").map((s) => s.url));
    for (const url of new Set((planText.match(URL_PATTERN) ?? []).map(cleanUrl))) {
      if (opened.has(url)) continue;
      sources.push({ url, kind: "fetch", used_for: "Cited in the plan; not reported as opened by Gemini CLI.", cited_in_answer: true });
    }
    return { planText, sources, models, stats };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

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

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

async function extractVendors(planText: string): Promise<{ answer_summary: string; vendors: SessionVendor[] }> {
  const res = await openai.chat.completions.create({
    model: EXTRACTION_MODEL,
    messages: [{ role: "user", content: EXTRACTION_INSTRUCTIONS.replace("{{plan}}", planText) }],
    response_format: { type: "json_object" },
  });
  const text = res.choices[0]?.message?.content ?? "";
  return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
}

async function runOne(
  category: string,
  question: CategoryQuestion,
  phrasing: PhrasingKey,
  model: string | null,
  runId: string,
  repeatIndex: number,
  configHash: string,
  runConfig: SessionRunConfig,
  profile: StackProfile | null
): Promise<void> {
  const developerRequest = phrasingText(question, phrasing);
  if (!developerRequest) {
    console.warn(`  [skip] ${question.id}/${phrasing}: no phrasing text`);
    return;
  }
  const prompt = buildPrompt(developerRequest);
  const sessionId = `${category}-${profile ? `${profile.id}-` : ""}${question.id}-${phrasing}-r${repeatIndex}-${crypto.randomUUID().slice(0, 8)}`;
  const askedAt = new Date().toISOString();
  console.log(`  -> ${sessionId}`);

  const { planText, sources, models, stats } = await runGemini(prompt, model, profile);
  const { answer_summary, vendors } = await extractVendors(planText);
  const total = (stats as { total_tokens?: number } | null)?.total_tokens;
  console.log(`     ${sources.filter((s) => s.kind === "search").length} searches, ${sources.filter((s) => s.kind === "fetch").length} fetched/cited URLs, models ${models.join("+") || "unknown"}, tokens ${total ?? "?"}`);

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
    agent: "gemini-cli",
    model: model ?? (models.join(" + ") || "gemini-cli auto"),
    prompt,
    asked_at: askedAt,
    answer_summary,
    plan_text: planText,
    vendors,
    sources,
    runner: "gemini-cli",
    recommended_vendor: vendors.find((v) => v.position === 1)?.name ?? null,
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
}

async function runWithConcurrency<T>(items: T[], concurrency: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      try {
        await fn(item);
      } catch (err) {
        console.warn(`  [failed, continuing] ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  });
  await Promise.all(workers);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const categoryPath = path.join(process.cwd(), "categories", `${args.category}.json`);
  // JA-09: the client's prompt edits laid over the file; prompts they turned off are skipped.
  const { config, fingerprint } = await loadCategoryWithEdits<CategoryConfig>(args.category, { includeOff: false });
  const wanted = args.questions ? new Set(args.questions) : null;
  const questions = config.questions.filter((q) => !wanted || wanted.has(q.id));
  if (wanted && questions.length !== wanted.size) throw new Error("--questions contains unknown question IDs");
  const questionIds = questions.map((q) => q.id);

  const promptDocHash = sha256(fs.readFileSync(path.join(process.cwd(), "docs", "session-prompt.md")));
  const effectivePromptHash = sha256(
    JSON.stringify({ systemFraming: SYSTEM_FRAMING, userPromptTemplate: buildPrompt("{{developerRequest}}"), extractionInstructions: EXTRACTION_INSTRUCTIONS })
  );
  const runConfig: SessionRunConfig = {
    agent: "gemini-cli",
    model: args.model ?? "gemini-cli auto",
    provider: "google",
    runner: "gemini-cli",
    runner_version: GEMINI_VERSION,
    runtime_version: process.version,
    allowed_tools: ["google_web_search", "web_fetch"],
    prompt_doc_hash: promptDocHash,
    effective_prompt_hash: effectivePromptHash,
    temperature: null,
    temperature_note: "The Gemini CLI does not expose temperature.",
    seed: null,
    seed_note: "The Gemini CLI does not expose a seed.",
    sampling_settings: { approval_mode: "plan", output_format: "stream-json", extraction_model: EXTRACTION_MODEL, session_timeout_ms: SESSION_TIMEOUT_MS },
    task_set: null,
    question_ids: questionIds,
    control_set: null,
    control_question_ids: [],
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
    runner: "gemini-cli",
    git_sha: gitSha(),
    category_hash: sha256(fs.readFileSync(categoryPath) + fingerprint),
    config_hash: configHash,
    config_json: JSON.stringify(runConfig),
    task_set: null,
    question_ids: questionIds,
    control_set: null,
    control_question_ids: [],
  };
  const runDir = runOutDir(args.category, args.profiles !== null);
  fs.mkdirSync(runDir, { recursive: true });
  const runPath = path.join(runDir, `${runId}.json`);
  fs.writeFileSync(runPath, JSON.stringify(runRecord, null, 2));

  const jobs = (args.profiles ?? [null]).flatMap((profile) =>
    questions.flatMap((question) =>
      args.phrasings.flatMap((phrasing) => Array.from({ length: args.repeats }, (_, i) => ({ question, phrasing, repeatIndex: i + 1, profile })))
    )
  );
  console.log(`Running ${jobs.length} Gemini CLI sessions for "${args.category}" (concurrency ${args.concurrency})`);

  try {
    await runWithConcurrency(jobs, args.concurrency, ({ question, phrasing, repeatIndex, profile }) =>
      runOne(args.category, question, phrasing, args.model, runId, repeatIndex, configHash, runConfig, profile)
    );
  } finally {
    runRecord.finished_at = new Date().toISOString();
    fs.writeFileSync(runPath, JSON.stringify(runRecord, null, 2));
  }
  console.log(`Done. Run \`npx tsx scripts/ingest.ts --category ${args.category}\` then \`npx tsx scripts/aggregate.ts --category ${args.category}\` to load results.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
