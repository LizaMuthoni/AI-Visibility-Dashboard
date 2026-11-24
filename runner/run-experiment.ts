#!/usr/bin/env tsx
// Docs and quick-start A/B experiment runner (T-08).
//
//   OPENROUTER_API_KEY=sk-or-... tsx runner/run-experiment.ts \
//     --experiment cloudinary-node-quickstart \
//     [--agent gpt-5.4-mini] [--repeats 5] [--variants current,runnable-quickstart] \
//     [--tasks install,auth] [--concurrency 4]
//
// For every (task, variant, repeat) the agent gets the task as a developer
// request plus search and fetch tools:
//   - web_search returns the experiment's fixed search_results, the same for
//     every variant
//   - web_fetch on one of the experiment's target_urls returns the variant's
//     docs for that page; a "current" variant without files fetches the
//     live page, and with files serves a frozen snapshot of today's docs
//   - web_fetch on anything else fetches the live page once per process and
//     reuses it, so all variants see the same third-party pages
// Jobs are shuffled before running, so no variant gets a systematically
// earlier or later slot.
//
// Sessions are written to data/experiments/<id>/sessions/, outside
// data/sessions/, so experiments never change the dashboard's metrics.
// Score them with `npx tsx scripts/experiment-report.ts --experiment <id>`.
//
// OPENROUTER_BASE_URL overrides the API endpoint (used by local tests).

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import OpenAI from "openai";
import { OPENROUTER_MODELS } from "../lib/openrouter";
import { AGENT_REGISTRY } from "../lib/agents";
import { PAGE_CHAR_LIMIT, htmlToText, isTargetUrl, validateExperiment, variantFileFor, variantFiles, type Experiment, type ExperimentSession, type ExperimentTask, type ExperimentVariant } from "../lib/experiments";
import { hashConfig } from "../lib/runs";

if (fs.existsSync(path.join(process.cwd(), ".env.local"))) {
  const envContent = fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf-8");
  envContent.split("\n").forEach((line) => {
    const [key, ...rest] = line.split("=");
    if (key && key.trim() && !key.startsWith("#") && process.env[key.trim()] === undefined) {
      process.env[key.trim()] = rest.join("=").trim();
    }
  });
}

if (!process.env.OPENROUTER_API_KEY) {
  console.error("Error: OPENROUTER_API_KEY not found in environment or .env.local");
  process.exit(1);
}

const client = new OpenAI({
  apiKey: process.env.OPENROUTER_API_KEY,
  baseURL: process.env.OPENROUTER_BASE_URL ?? "https://openrouter.ai/api/v1",
});

const DEFAULT_AGENT = "gpt-5.4-mini";
const MAX_TURNS = 25;
const FETCH_TIMEOUT_MS = 15000;

const SYSTEM_FRAMING = `You are an AI coding assistant working in a developer's project. The developer asks for something to be built. Research it using the search and fetch functions, then write a short numbered implementation plan with the exact install command, configuration and code the developer should use. Be specific and decisive, as you would be for a real developer.

Rules:
- Use the provided search and fetch functions to read the documentation you need.
- Include the commands and code inline in the plan.
- Return only the plan.`;

interface Args {
  experiment: string;
  agent: string;
  model: string;
  repeats: number;
  concurrency: number;
  variants?: string[];
  tasks?: string[];
}

function parseArgs(argv: string[]): Args {
  const raw: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) continue;
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      raw[argv[i].slice(2)] = next;
      i++;
    } else {
      raw[argv[i].slice(2)] = "true";
    }
  }
  if (!raw.experiment) {
    console.error(
      "Usage: tsx runner/run-experiment.ts --experiment <id> [--agent <id>] [--repeats 5] [--variants a,b] [--tasks a,b] [--concurrency 4]"
    );
    process.exit(1);
  }
  const agent = raw.agent ?? DEFAULT_AGENT;
  const model = (OPENROUTER_MODELS as Record<string, string>)[agent];
  if (!model) {
    console.error(`Unknown --agent "${agent}". Must be one of: ${AGENT_REGISTRY.map((a) => a.id).join(", ")}`);
    process.exit(1);
  }
  const repeats = raw.repeats ? Number.parseInt(raw.repeats, 10) : 5;
  if (!Number.isInteger(repeats) || repeats < 1) {
    console.error("--repeats must be a positive integer");
    process.exit(1);
  }
  const list = (value?: string) => value?.split(",").map((v) => v.trim()).filter(Boolean);
  return {
    experiment: raw.experiment,
    agent,
    model,
    repeats,
    concurrency: raw.concurrency ? Math.max(1, Number.parseInt(raw.concurrency, 10)) : 4,
    variants: list(raw.variants),
    tasks: list(raw.tasks),
  };
}

function loadExperiment(id: string): { experiment: Experiment; dir: string } {
  const dir = path.join(process.cwd(), "experiments", id);
  const file = path.join(dir, "experiment.json");
  if (!fs.existsSync(file)) throw new Error(`No experiment at experiments/${id}/experiment.json`);
  const { experiment, errors } = validateExperiment(JSON.parse(fs.readFileSync(file, "utf-8")));
  if (!experiment) throw new Error(`experiments/${id}/experiment.json is invalid:\n  - ${errors.join("\n  - ")}`);
  if (experiment.id !== id) throw new Error(`experiments/${id}/experiment.json has id "${experiment.id}", expected "${id}"`);
  for (const v of experiment.variants) {
    for (const file of variantFiles(v)) {
      if (!fs.existsSync(path.join(dir, file))) throw new Error(`Variant "${v.id}" file ${file} doesn't exist`);
    }
  }
  return { experiment, dir };
}

// One live fetch per URL per process, shared by every variant.
const pageCache = new Map<string, Promise<{ text: string; error?: string }>>();

function fetchLive(url: string): Promise<{ text: string; error?: string }> {
  const cached = pageCache.get(url);
  if (cached) return cached;
  const pending = (async () => {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: { "user-agent": "Mozilla/5.0 (compatible; AgentSq-experiment/1.0)" },
      });
      if (!response.ok) return { text: `[Fetch failed: HTTP ${response.status}]`, error: `HTTP ${response.status}` };
      const body = await response.text();
      const type = response.headers.get("content-type") ?? "";
      return { text: type.includes("html") ? htmlToText(body) : body.slice(0, PAGE_CHAR_LIMIT) };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { text: `[Fetch failed: ${message}]`, error: message };
    }
  })();
  pageCache.set(url, pending);
  return pending;
}

const TOOLS: OpenAI.Chat.ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "web_search",
      description: "Search the web for information",
      parameters: { type: "object", properties: { query: { type: "string", description: "The search query" } }, required: ["query"] },
    },
  },
  {
    type: "function",
    function: {
      name: "web_fetch",
      description: "Fetch the contents of a web page",
      parameters: { type: "object", properties: { url: { type: "string", description: "The URL to fetch" } }, required: ["url"] },
    },
  },
];

async function runOne(
  experiment: Experiment,
  task: ExperimentTask,
  variant: ExperimentVariant,
  docs: Map<string, string>,
  repeatIndex: number,
  args: Args,
  outDir: string,
  runId: string,
  configHash: string
): Promise<void> {
  const sessionId = `${experiment.id}-${variant.id}-${task.id}-r${repeatIndex}-${crypto.randomUUID().slice(0, 8)}`;
  const session: ExperimentSession & { run_id: string; config_hash: string } = {
    session_id: sessionId,
    run_id: runId,
    config_hash: configHash,
    experiment_id: experiment.id,
    variant_id: variant.id,
    task_id: task.id,
    repeat_index: repeatIndex,
    agent: args.agent,
    model: args.model,
    asked_at: new Date().toISOString(),
    plan_text: "",
    fetches: [],
    searches: [],
    exposed: false,
  };
  console.log(`  -> ${sessionId}`);

  const searchText = experiment.search_results
    .map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}\n   ${r.snippet}`)
    .join("\n");
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    { role: "system", content: SYSTEM_FRAMING },
    { role: "user", content: `Developer request: "${task.prompt}"\n\nResearch it and write the implementation plan.` },
  ];

  try {
    for (let turn = 0; turn < MAX_TURNS; turn++) {
      const response = await client.chat.completions.create({ model: args.model, max_tokens: 6000, tools: TOOLS, tool_choice: "auto", messages });
      const message = response.choices[0].message;
      messages.push({ role: "assistant", content: message.content, tool_calls: message.tool_calls } as OpenAI.Chat.ChatCompletionAssistantMessageParam);
      if (message.content) session.plan_text += (session.plan_text ? "\n\n" : "") + message.content;
      const calls = (message.tool_calls ?? []).filter((c) => c.type === "function");
      if (calls.length === 0) break;

      for (const call of calls) {
        let input: { query?: string; url?: string } = {};
        try {
          input = JSON.parse(call.function.arguments);
        } catch {
          // Treated as a call with no arguments below.
        }
        let content: string;
        if (call.function.name === "web_search" && input.query) {
          session.searches.push(input.query);
          content = searchText || "No results.";
        } else if (call.function.name === "web_fetch" && input.url) {
          const target = isTargetUrl(input.url, experiment.target_urls);
          if (target) session.exposed = true;
          const file = target ? variantFileFor(variant, input.url) : null;
          if (file !== null) {
            session.fetches.push({ url: input.url, served_variant: true });
            content = docs.get(file)!;
          } else {
            const page = await fetchLive(input.url);
            session.fetches.push({ url: input.url, served_variant: false, ...(page.error ? { error: page.error } : {}) });
            content = page.text;
          }
        } else {
          content = "Invalid tool call: missing arguments.";
        }
        messages.push({ role: "tool", tool_call_id: call.id, content });
      }
    }
  } catch (err) {
    session.error = err instanceof Error ? err.message : String(err);
    console.warn(`  [failed] ${sessionId}: ${session.error}`);
  }

  fs.writeFileSync(path.join(outDir, `${sessionId}.json`), JSON.stringify(session, null, 2));
}

function shuffle<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { experiment, dir } = loadExperiment(args.experiment);

  const variants = args.variants ? experiment.variants.filter((v) => args.variants!.includes(v.id)) : experiment.variants;
  if (args.variants && variants.length !== args.variants.length) throw new Error(`Unknown variant in --variants ${args.variants.join(",")}`);
  if (!variants.some((v) => v.kind === "current")) throw new Error(`--variants must include the "current" variant to compare against`);
  const tasks = args.tasks ? experiment.tasks.filter((t) => args.tasks!.includes(t.id)) : experiment.tasks;
  if (args.tasks && tasks.length !== args.tasks.length) throw new Error(`Unknown task in --tasks ${args.tasks.join(",")}`);

  // Every docs file, read once up front so a run can't pick up edits halfway.
  const docs = new Map(variants.flatMap((v) => variantFiles(v)).map((file) => [file, fs.readFileSync(path.join(dir, file), "utf-8")]));
  const runConfig = {
    experiment_id: experiment.id,
    experiment_hash: hashConfig(experiment),
    docs_hashes: Object.fromEntries([...docs].map(([file, text]) => [file, hashConfig(text)])),
    agent: args.agent,
    model: args.model,
    provider: "openrouter",
    system_framing_hash: hashConfig(SYSTEM_FRAMING),
    fetch_mode: "live, cached per run; variant docs served on target pages",
    search_mode: "fixed experiment search_results",
    tasks: tasks.map((t) => t.id),
    variants: variants.map((v) => v.id),
    repeats: args.repeats,
  };
  const configHash = hashConfig(runConfig);
  const runId = crypto.randomUUID();
  const outDir = path.join(process.cwd(), "data", "experiments", experiment.id, "sessions");
  const runDir = path.join(process.cwd(), "data", "experiments", experiment.id, "runs");
  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(runDir, { recursive: true });
  const runPath = path.join(runDir, `${runId}.json`);
  const run = { run_id: runId, started_at: new Date().toISOString(), finished_at: null as string | null, config_hash: configHash, config: runConfig };
  fs.writeFileSync(runPath, JSON.stringify(run, null, 2));

  const jobs = shuffle(
    tasks.flatMap((task) =>
      variants.flatMap((variant) => Array.from({ length: args.repeats }, (_, i) => ({ task, variant, repeatIndex: i + 1 })))
    )
  );
  console.log(
    `Running ${jobs.length} sessions for experiment "${experiment.id}" (${tasks.length} tasks x ${variants.length} variants x ${args.repeats} repeats, agent ${args.agent} -> ${args.model})`
  );

  let next = 0;
  try {
    await Promise.all(
      Array.from({ length: Math.min(args.concurrency, jobs.length) }, async () => {
        while (next < jobs.length) {
          const job = jobs[next++];
          await runOne(experiment, job.task, job.variant, docs, job.repeatIndex, args, outDir, runId, configHash);
        }
      })
    );
  } finally {
    run.finished_at = new Date().toISOString();
    fs.writeFileSync(runPath, JSON.stringify(run, null, 2));
  }
  console.log(`Done. Run \`npx tsx scripts/experiment-report.ts --experiment ${experiment.id}\` to score it.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
