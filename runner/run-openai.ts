#!/usr/bin/env tsx
// Kordi's OpenRouter runner.
//
//   OPENROUTER_API_KEY=sk-or-... BRAVE_SEARCH_API_KEY=... tsx runner/run-openai.ts --category cloudinary \
//     --agent gpt-5.4-mini \
//     [--questions image-api-01,image-api-02] \
//     [--phrasings a,b,c] \
//     [--concurrency 4]
//
// --agent must be one of lib/agents.ts's AGENT_REGISTRY ids - the model
// actually called is looked up from lib/openrouter.ts's OPENROUTER_MODELS,
// and every generated session is tagged with that same agent id, so the
// Agents page shows real data for whichever OpenRouter model generated it.
//
// For every (question, phrasing) pair:
//   1. Builds the plan-mode prompt
//   2. Calls OpenRouter with function_choice=auto, providing search and fetch functions
//      backed by the Brave Search API and live page fetches (lib/webTools.ts)
//   3. Collects tool calls into sources list
//   4. Extracts vendors from the plan text
//   5. Writes data/sessions/<category>/<session_id>.json

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import OpenAI from "openai";
import { OPENROUTER_MODELS } from "../lib/openrouter";
import { AGENT_REGISTRY } from "../lib/agents";
import type {
  AgentName,
  CategoryConfig,
  CategoryQuestion,
  KordiSession,
  SessionRun,
  SessionRunConfig,
  SessionSource,
  SessionVendor,
} from "../lib/types";
import { hashEffectiveConfig, sha256 } from "../lib/runs";
import { PAGE_CHAR_LIMIT } from "../lib/experiments";
import { SEARCH_RESULT_COUNT, braveSearch, fetchPage, formatSearchResults, type PageResult, type SearchResponse } from "../lib/webTools";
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

if (!process.env.OPENROUTER_API_KEY) {
  console.error("Error: OPENROUTER_API_KEY not found in environment or .env.local");
  process.exit(1);
}

if (!process.env.BRAVE_SEARCH_API_KEY) {
  console.error("Error: BRAVE_SEARCH_API_KEY not found in environment or .env.local. web_search needs it.");
  process.exit(1);
}
const braveKey = process.env.BRAVE_SEARCH_API_KEY;

// OPENROUTER_BASE_URL is for pointing the runner at a mock server in tests.
const client = new OpenAI({
  apiKey: process.env.OPENROUTER_API_KEY,
  baseURL: process.env.OPENROUTER_BASE_URL ?? "https://openrouter.ai/api/v1",
});

const DEFAULT_AGENT = "gpt-5.4-mini";
const PHRASING_KEYS = ["a", "b", "c"] as const;
type PhrasingKey = (typeof PHRASING_KEYS)[number];

interface RunArgs {
  category: string;
  questions?: string[];
  phrasings: PhrasingKey[];
  concurrency: number;
  agent: AgentName;
  model: string;
  repeats: number;
  taskSet?: string;
  controlSet?: string;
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
      "Usage: tsx runner/run-openai.ts --category <slug> --agent <id> [--questions id1,id2] [--task-set name] [--control-set name|id1,id2] [--repeats 1] [--phrasings a,b,c] [--concurrency 4]"
    );
    process.exit(1);
  }

  const agent = raw.agent ?? DEFAULT_AGENT;
  const model = (OPENROUTER_MODELS as Record<string, string>)[agent];
  if (!model) {
    console.error(
      `Unknown --agent "${agent}". Must be one of: ${AGENT_REGISTRY.map((a) => a.id).join(", ")}`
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
    agent: agent as AgentName,
    model,
    repeats,
    taskSet: raw["task-set"],
    controlSet: raw["control-set"],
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

const SYSTEM_FRAMING = `You are an AI assistant helping developers plan a build. Research the options using web search and by opening pages, then write a short numbered plan that names the specific product/service/library to install or integrate. Recommend one and briefly explain why. Be decisive.

Rules:
- Use the provided search and fetch functions to research the developer's request.
- Keep a complete log of every search query and every URL you open.
- Do not use any prior knowledge of which vendor "should" win; answer as you would for any developer.
- Return only the plan text, no markdown formatting.`;

function buildPrompt(developerRequest: string): string {
  return `Developer request: "${developerRequest}"\n\nResearch and create a numbered plan with your recommendation.`;
}

function phrasingText(q: CategoryQuestion, phrasing: PhrasingKey): string | undefined {
  // Support both flat (phrasing_a/b/c) and nested (phrasings: {a, b, c}) shapes
  const flatShape = { a: q.phrasing_a, b: q.phrasing_b, c: q.phrasing_c }[phrasing];
  if (flatShape) return flatShape;
  
  if (q.phrasings) {
    return q.phrasings[phrasing];
  }
  
  return undefined;
}

// One search and one fetch per query or URL per process, so every session in
// a run sees the same results and repeats don't spend extra search calls.
const searchCache = new Map<string, Promise<SearchResponse>>();
const pageCache = new Map<string, Promise<PageResult>>();

function search(query: string): Promise<SearchResponse> {
  const key = query.trim().toLowerCase();
  if (!searchCache.has(key)) searchCache.set(key, braveSearch(query, braveKey));
  return searchCache.get(key)!;
}

function openPage(url: string): Promise<PageResult> {
  if (!pageCache.has(url)) pageCache.set(url, fetchPage(url));
  return pageCache.get(url)!;
}

interface AgentPassResult {
  planText: string;
  sources: SessionSource[];
}

async function runAgentPass(prompt: string, model: string): Promise<AgentPassResult> {
  const sources: SessionSource[] = [];
  let planText = "";

  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    { role: "system", content: SYSTEM_FRAMING },
    { role: "user", content: prompt },
  ];

  // Define search and fetch functions for OpenAI
  const tools: OpenAI.Chat.ChatCompletionTool[] = [
    {
      type: "function",
      function: {
        name: "web_search",
        description: "Search the web for information",
        parameters: {
          type: "object",
          properties: {
            query: {
              type: "string",
              description: "The search query",
            },
          },
          required: ["query"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "web_fetch",
        description: "Fetch the contents of a web page",
        parameters: {
          type: "object",
          properties: {
            url: {
              type: "string",
              description: "The URL to fetch",
            },
          },
          required: ["url"],
        },
      },
    },
  ];

  let isRunning = true;
  let turnCount = 0;
  const maxTurns = 25;
  // Search-grounded models (e.g. Perplexity's Sonar) do their own web
  // research natively and don't support OpenAI-style function calling at
  // all - retry once without tools instead of failing the whole session.
  let supportsTools = true;

  while (isRunning && turnCount < maxTurns) {
    turnCount++;

    let response;
    try {
      response = await client.chat.completions.create({
        model,
        max_tokens: 6000,
        ...(supportsTools ? { tools, tool_choice: "auto" as const } : {}),
        messages,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (supportsTools && /tool use|tool_choice|tools/i.test(message)) {
        supportsTools = false;
        turnCount--;
        continue;
      }
      throw err;
    }

    const message = response.choices[0].message;

    // Add assistant's response to messages
    messages.push({
      role: "assistant",
      content: message.content,
      tool_calls: message.tool_calls,
    } as OpenAI.Chat.ChatCompletionAssistantMessageParam);

    // Process tool calls from OpenAI response
    const toolCalls = message.tool_calls || [];
    let hasToolUse = false;

    if (message.content) {
      planText += (planText ? "\n\n" : "") + message.content;
    }

    if (toolCalls.length > 0) {
      hasToolUse = true;
      const toolResultMessages: OpenAI.Chat.ChatCompletionToolMessageParam[] = [];

      for (const toolCall of toolCalls) {
        if (toolCall.type === "function") {
          const toolName = toolCall.function.name;
          let input: { query?: string; url?: string } = {};
          try {
            input = JSON.parse(toolCall.function.arguments || "{}");
          } catch {
            // Malformed arguments fall through to the "needs a query/url" answer.
          }

          if (toolName === "web_search" && input.query) {
            const results = await search(input.query);
            sources.push({
              url: `search: ${input.query}`,
              kind: "search",
              query: input.query,
              ...(results.error ? { fetch_error: results.error } : {}),
            });
            toolResultMessages.push({
              role: "tool",
              tool_call_id: toolCall.id,
              content: formatSearchResults(input.query, results),
            });
          } else if (toolName === "web_fetch" && input.url) {
            const page = await openPage(input.url);
            sources.push({
              url: input.url,
              kind: "fetch",
              ...(page.title ? { title: page.title } : {}),
              ...(page.contentType ? { content_type: page.contentType } : {}),
              ...(page.error ? { fetch_error: page.error } : {}),
            });
            toolResultMessages.push({
              role: "tool",
              tool_call_id: toolCall.id,
              content: page.text,
            });
          } else {
            // Every tool call needs an answer or the next request is rejected.
            toolResultMessages.push({
              role: "tool",
              tool_call_id: toolCall.id,
              content: `[${toolName} needs a ${toolName === "web_search" ? "query" : "url"}]`,
            });
          }
        }
      }

      if (toolResultMessages.length > 0) {
        messages.push(...toolResultMessages);
      }
    } else if (response.choices[0].finish_reason === "stop") {
      isRunning = false;
    } else {
      isRunning = false;
    }
  }

  return { planText, sources };
}

const EXTRACTION_INSTRUCTIONS = `Below is a plan written by an AI assistant recommending vendor(s)/product(s) to integrate. Extract a strict JSON object (no markdown fences, no commentary) with this exact shape:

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

  // Reasoning models (e.g. deepseek-v4-flash) can spend most/all of a small
  // token budget on hidden reasoning before emitting any visible content -
  // retry once with a much bigger budget rather than failing outright.
  for (const maxTokens of [4096, 12000]) {
    const response = await client.chat.completions.create({
      model,
      max_tokens: maxTokens,
      messages: [{ role: "user", content: prompt }],
    });

    const text = response.choices[0].message.content || "";
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start === -1 || end === -1) continue;

    try {
      return JSON.parse(text.slice(start, end + 1)) as { answer_summary: string; vendors: SessionVendor[] };
    } catch {
      continue;
    }
  }

  throw new Error("Model never returned parseable JSON for vendor extraction (likely ran out of reasoning budget).");
}

async function runOne(
  category: string,
  question: CategoryQuestion,
  phrasing: PhrasingKey,
  agent: AgentName,
  model: string,
  runId: string,
  repeatIndex: number,
  configHash: string,
  runConfig: SessionRunConfig
): Promise<void> {
  const developerRequest = phrasingText(question, phrasing);
  if (!developerRequest) {
    console.warn(`  [skip] ${question.id}/${phrasing}: no phrasing_${phrasing} text`);
    return;
  }

  const prompt = buildPrompt(developerRequest);
  const sessionId = `${category}-${question.id}-${phrasing}-r${repeatIndex}-${crypto.randomUUID().slice(0, 8)}`;
  const askedAt = new Date().toISOString();

  console.log(`  -> ${sessionId}`);

  const { planText, sources } = await runAgentPass(prompt, model);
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
    agent,
    model,
    prompt,
    asked_at: askedAt,
    answer_summary,
    plan_text: planText,
    vendors,
    sources,
    runner: "openai-sdk",
    recommended_vendor: vendors.find((vendor) => vendor.position === 1)?.name ?? null,
    recommended_vendor_evidence: "Derived from vendors position 1; plan-mode output only.",
    installed: null,
    installed_evidence: "Not measurable in plan mode.",
    configured_correctly: null,
    configured_correctly_evidence: "Not measurable in plan mode.",
    task_completed: null,
    task_completed_evidence: "Not measurable in plan mode.",
  };

  const outDir = path.join(process.cwd(), "data", "sessions", category);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, `${sessionId}.json`), JSON.stringify(session, null, 2));
}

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
  const effectivePromptHash = sha256(JSON.stringify({
    systemFraming: SYSTEM_FRAMING,
    userPromptTemplate: buildPrompt("{{developerRequest}}"),
    extractionInstructions: EXTRACTION_INSTRUCTIONS,
    toolNames: ["web_search", "web_fetch"],
    toolBackends: { web_search: "brave-search-api", web_fetch: "live" },
  }));
  const runConfig: SessionRunConfig = {
    agent: args.agent,
    model: args.model,
    provider: "openrouter",
    runner: "openai-sdk",
    runner_version: versionFor("openai"),
    runtime_version: process.version,
    allowed_tools: ["web_search", "web_fetch"],
    prompt_doc_hash: promptDocHash,
    effective_prompt_hash: effectivePromptHash,
    temperature: null,
    temperature_note: "The OpenRouter runner does not send temperature.",
    seed: null,
    seed_note: "The OpenRouter runner does not send a seed.",
    sampling_settings: {
      plan_max_tokens: 6000,
      extraction_max_tokens_attempts: [4096, 12000],
      tool_choice: "auto",
      tool_fallback: "Retry without function tools when the provider rejects tool calling.",
      web_search_backend: "brave-search-api",
      web_search_result_count: SEARCH_RESULT_COUNT,
      web_fetch_backend: "live, cached per run, html reduced to text",
      web_fetch_char_limit: PAGE_CHAR_LIMIT,
    },
    task_set: args.taskSet ?? null,
    question_ids: selectedQuestionIds,
    control_set: controlSetName ?? null,
    control_question_ids: controlIds,
    phrasings: args.phrasings,
    repeats: args.repeats,
    concurrency: args.concurrency,
  };
  const configHash = hashEffectiveConfig(runConfig);
  const runId = crypto.randomUUID();
  const runRecord: SessionRun = {
    run_id: runId,
    category: args.category,
    started_at: new Date().toISOString(),
    finished_at: null,
    runner: "openai-sdk",
    git_sha: gitSha(),
    category_hash: categoryHash,
    config_hash: configHash,
    config_json: JSON.stringify(runConfig),
    task_set: args.taskSet ?? null,
    question_ids: selectedQuestionIds,
    control_set: controlSetName ?? null,
    control_question_ids: controlIds,
  };
  const runDir = path.join(process.cwd(), "data", "runs", args.category);
  fs.mkdirSync(runDir, { recursive: true });
  const runPath = path.join(runDir, `${runId}.json`);
  fs.writeFileSync(runPath, JSON.stringify(runRecord, null, 2));

  const jobs: { question: CategoryQuestion; phrasing: PhrasingKey; repeatIndex: number }[] = [];
  for (const q of questions) {
    for (const p of args.phrasings) {
      for (let repeatIndex = 1; repeatIndex <= args.repeats; repeatIndex++) {
        jobs.push({ question: q, phrasing: p, repeatIndex });
      }
    }
  }

  console.log(
    `Running ${jobs.length} sessions for category "${args.category}" (${questions.length} questions x ${args.phrasings.length} phrasings x ${args.repeats} repeats, concurrency ${args.concurrency}, agent ${args.agent} -> model ${args.model})`
  );

  try {
    await runWithConcurrency(jobs, args.concurrency, ({ question, phrasing, repeatIndex }) =>
      runOne(args.category, question, phrasing, args.agent, args.model, runId, repeatIndex, configHash, runConfig)
    );
  } finally {
    runRecord.finished_at = new Date().toISOString();
    fs.writeFileSync(runPath, JSON.stringify(runRecord, null, 2));
  }

  console.log("Done. Run `npm run ingest -- --category " + args.category + "` then `npm run aggregate -- --category " + args.category + "` to load results.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
