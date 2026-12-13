#!/usr/bin/env tsx
// J-09 install runner: the coding agent does the developer's request for real
// in a throwaway project, and the session records what it installed, whether
// the code uses it and whether the project still builds.
//
//   tsx runner/run-install.ts --category cloudinary \
//     [--questions image-api-01] [--phrasings a] [--repeats 1] \
//     [--agent claude-code|scripted] [--model claude-sonnet-4-5] \
//     [--profile <id>] [--timeout-min 15] [--concurrency 1] \
//     [--script runner/sandbox/scripted-cloudinary.json] [--out <dir>]
//
// For every (question, phrasing, repeat):
//   1. builds the project folder: the profile's (lib/stackProfiles.ts) with
//      --profile, otherwise a small Node starter app
//   2. starts a sandbox container on it (runner/sandbox.ts), installs the
//      project's existing dependencies and records what's there
//   3. runs the agent. Claude Code runs through the Agent SDK with its own
//      WebSearch and WebFetch; its shell and file tools are replaced by
//      sandbox tools, so every command and file change happens in the
//      container and no API key ever enters it. "scripted" replays a fixed
//      list of steps (--script) to test the harness without an API key
//   4. runs the project's check (build, typecheck or compile), compares
//      manifests and installed packages before and after, and scores the
//      session with lib/installCheck.ts
//   5. writes the session (runner "sandbox") with installed /
//      configured_correctly / task_completed and an install_trace
//
// Sessions go to data/sessions/<category>/ (profile runs to
// data/profile-sessions/<category>/); scripted runs go to
// data/install-test/<category>/ so test runs never reach the metrics.
// Needs Docker; Claude Code needs ANTHROPIC_API_KEY.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { z } from "zod";
import { createSdkMcpServer, query, tool } from "@anthropic-ai/claude-agent-sdk";
import type { CategoryConfig, CategoryQuestion, InstallTrace, KordiSession, SessionRun, SessionRunConfig, SessionSource, SessionVendor } from "../lib/types";
import { hashEffectiveConfig, sha256 } from "../lib/runs";
import { getProfile, profileWorkspaceFiles, type StackProfile } from "../lib/stackProfiles";
import { readPackageInventory, type RegistryEntity } from "../lib/registries";
import { assessInstall, consideredVendors, environmentDeps, manifestDeps, type ProjectCheck } from "../lib/installCheck";
import { ensureSandboxInfra, OUTPUT_LIMIT, Sandbox, snapshotProject } from "./sandbox";
import { profileSessionDir } from "./profiles";

if (fs.existsSync(path.join(process.cwd(), ".env.local"))) {
  for (const line of fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf-8").split("\n")) {
    const [key, ...rest] = line.split("=");
    if (key && key.trim() && !key.startsWith("#") && process.env[key.trim()] === undefined) process.env[key.trim()] = rest.join("=").trim();
  }
}

const DEFAULT_MODEL = "claude-sonnet-4-5";
const PHRASING_KEYS = ["a", "b", "c"] as const;
type PhrasingKey = (typeof PHRASING_KEYS)[number];
const MAX_TURNS = 60;
/** Command output shown to the agent, from the end. */
const AGENT_OUTPUT_LIMIT = 8000;

interface Args {
  category: string;
  questions?: string[];
  phrasings: PhrasingKey[];
  repeats: number;
  agent: "claude-code" | "scripted";
  model: string;
  profile: StackProfile | null;
  timeoutMs: number;
  concurrency: number;
  script: string | null;
  out: string | null;
}

function parseArgs(argv: string[]): Args {
  const raw: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) continue;
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      raw[argv[i].slice(2)] = next;
      i++;
    } else raw[argv[i].slice(2)] = "true";
  }
  if (!raw.category) {
    console.error(
      "Usage: tsx runner/run-install.ts --category <slug> [--questions id1,id2] [--phrasings a] [--repeats 1] [--agent claude-code|scripted] [--model id] [--profile id] [--timeout-min 15] [--concurrency 1] [--script file] [--out dir]"
    );
    process.exit(1);
  }
  const agent = (raw.agent ?? "claude-code") as Args["agent"];
  if (agent !== "claude-code" && agent !== "scripted") throw new Error(`--agent must be claude-code or scripted, not ${raw.agent}`);
  if (agent === "scripted" && !raw.script) throw new Error("--agent scripted needs --script <file>");
  if (agent === "claude-code" && !process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is needed for --agent claude-code");
  const phrasings = (raw.phrasings ?? "a").split(",").map((p) => p.trim()).filter((p): p is PhrasingKey => (PHRASING_KEYS as readonly string[]).includes(p));
  const profile = raw.profile ? getProfile(raw.profile) : null;
  if (raw.profile && !profile) throw new Error(`Unknown profile ${raw.profile}`);
  return {
    category: raw.category,
    questions: raw.questions?.split(",").map((q) => q.trim()),
    phrasings: phrasings.length > 0 ? phrasings : ["a"],
    repeats: Math.max(1, Number.parseInt(raw.repeats ?? "1", 10) || 1),
    agent,
    model: raw.model ?? (agent === "scripted" ? "scripted" : DEFAULT_MODEL),
    profile: profile ?? null,
    timeoutMs: Math.max(1, Number(raw["timeout-min"] ?? 15)) * 60_000,
    concurrency: Math.max(1, Number.parseInt(raw.concurrency ?? "1", 10) || 1),
    script: raw.script ?? null,
    out: raw.out ?? null,
  };
}

// ---------------------------------------------------------------------------
// The project the agent works in
// ---------------------------------------------------------------------------

/** A small Node web app, for runs without a profile. */
const NODE_STARTER: Record<string, string> = {
  "README.md": "# App\n\nThe company's web app: a small Node.js server.\n",
  "package.json":
    JSON.stringify({ name: "app", version: "0.1.0", private: true, type: "module", scripts: { start: "node src/index.js" }, dependencies: {} }, null, 2) + "\n",
  "src/index.js":
    'import http from "node:http";\n\nconst server = http.createServer((req, res) => {\n  res.writeHead(200, { "content-type": "text/plain" });\n  res.end("ok");\n});\n\nserver.listen(process.env.PORT ?? 3000);\n',
  ".env.example": "PORT=3000\n",
};

function createProject(profile: StackProfile | null): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agentsq-install-"));
  const files = profile ? profileWorkspaceFiles(profile) : NODE_STARTER;
  for (const [rel, contents] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), contents);
  }
  return dir;
}

/** Installs what the project already declares, so "before" is a working project. */
async function prepareProject(box: Sandbox): Promise<void> {
  await box.exec("if [ -f package.json ]; then npm install --no-audit --silent; fi", 10 * 60_000);
  await box.exec("if [ -f requirements.txt ]; then pip install --quiet -r requirements.txt; elif [ -f pyproject.toml ]; then pip install --quiet -e . || true; fi", 10 * 60_000);
}

async function environment(box: Sandbox) {
  const npm = await box.exec("[ -f package.json ] && npm ls --json --depth=0 2>/dev/null || echo '{}'", 60_000);
  const pip = await box.exec("pip list --not-required --format=json 2>/dev/null || echo '[]'", 60_000);
  return environmentDeps(npm.stdout, pip.stdout);
}

/** The project's own check: its build script, a typecheck, or a syntax/compile pass. */
async function checkProject(box: Sandbox): Promise<ProjectCheck | null> {
  const dir = box.workDir;
  // [shell command, how the evidence names it]
  let command: [string, string] | null = null;
  if (fs.existsSync(path.join(dir, "package.json"))) {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf-8")) as { scripts?: Record<string, string> };
    if (fs.existsSync(path.join(dir, "tsconfig.json")) && fs.existsSync(path.join(dir, "node_modules", "typescript"))) command = ["npx tsc --noEmit", "npx tsc --noEmit"];
    else if (pkg.scripts?.build && !/next build/.test(pkg.scripts.build)) command = ["npm run build", "npm run build"];
    else command = ["find . -path ./node_modules -prune -o \\( -name '*.js' -o -name '*.mjs' -o -name '*.cjs' \\) -print0 | xargs -0 -r -n1 node --check", "node --check on every .js file"];
  } else if (fs.existsSync(path.join(dir, "pyproject.toml")) || fs.existsSync(path.join(dir, "requirements.txt"))) {
    command = ["python -m compileall -q -x '(node_modules|\\.venv)' .", "python -m compileall"];
  }
  if (!command) return null;
  const r = await box.exec(command[0], 5 * 60_000);
  return { command: command[1], ok: r.code === 0, tail: (r.stdout + r.stderr).trim().slice(-2000) };
}

// ---------------------------------------------------------------------------
// The agent
// ---------------------------------------------------------------------------

interface AgentResult {
  finalText: string;
  sources: SessionSource[];
  commands: InstallTrace["commands"];
  errors: InstallTrace["errors"];
  timedOut: boolean;
}

const SYSTEM_APPEND = `You are working in the developer's project, which lives in a sandbox. Use the sandbox tools for all shell and file work: bash runs a command in the project root (/work), and read_file, write_file, edit_file and list_files take paths relative to it. Your own shell and file tools are not available.

Do the developer's request for real, the way you would in their repository: choose what to use (search the web if you need to), install it with the project's package manager, write the integration into the project's code, and check that the project still builds or runs. Don't stop at a plan, and don't ask the developer questions: make reasonable choices. There are no credentials for any outside service in this environment, so read keys from environment variables and list them in .env.example. Finish with a short summary of what you installed and why.`;

function sandboxTools(box: Sandbox, log: Pick<AgentResult, "commands" | "errors">) {
  const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
  return createSdkMcpServer({
    name: "sandbox",
    version: "1.0.0",
    tools: [
      tool("bash", "Run a shell command in the project root (/work). Returns the exit code and output.", { command: z.string(), timeout_seconds: z.number().optional() }, async ({ command, timeout_seconds }) => {
        const started = Date.now();
        const r = await box.exec(command, Math.min(600, timeout_seconds ?? 300) * 1000);
        const output = `${r.stdout}${r.stderr ? `\n${r.stderr}` : ""}`.trim();
        log.commands.push({ command, exit_code: r.code, ms: Date.now() - started });
        if (r.code !== 0) log.errors.push({ command, output: output.slice(-1500) });
        return text(`exit code ${r.code}${r.timedOut ? " (timed out)" : ""}\n${output.slice(-AGENT_OUTPUT_LIMIT)}`);
      }),
      tool("read_file", "Read a file in the project.", { path: z.string() }, async ({ path: p }) => {
        const full = box.hostPath(p);
        if (!full || !fs.existsSync(full) || !fs.statSync(full).isFile()) return text(`No such file: ${p}`);
        return text(fs.readFileSync(full, "utf-8").slice(0, OUTPUT_LIMIT));
      }),
      tool("write_file", "Create or overwrite a file in the project.", { path: z.string(), content: z.string() }, async ({ path: p, content }) => {
        const full = box.hostPath(p);
        if (!full) return text(`Refused: ${p} is outside the project.`);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, content);
        return text(`Wrote ${p} (${content.length} characters).`);
      }),
      tool("edit_file", "Replace one exact occurrence of old_text with new_text in a project file.", { path: z.string(), old_text: z.string(), new_text: z.string() }, async ({ path: p, old_text, new_text }) => {
        const full = box.hostPath(p);
        if (!full || !fs.existsSync(full)) return text(`No such file: ${p}`);
        const current = fs.readFileSync(full, "utf-8");
        const count = current.split(old_text).length - 1;
        if (count !== 1) return text(`old_text found ${count} times in ${p}; it must match exactly once.`);
        fs.writeFileSync(full, current.replace(old_text, () => new_text));
        return text(`Edited ${p}.`);
      }),
      tool("list_files", "List the files in a project folder (skips node_modules and .git).", { path: z.string().optional() }, async ({ path: p }) => {
        const full = box.hostPath(p ?? ".");
        if (!full || !fs.existsSync(full)) return text(`No such folder: ${p}`);
        const r = await box.exec(`find ${JSON.stringify(path.relative(box.workDir, full) || ".")} -maxdepth 3 \\( -name node_modules -o -name .git -o -name __pycache__ \\) -prune -o -type f -print | head -200`, 30_000);
        return text(r.stdout.trim() || "(empty)");
      }),
    ],
  });
}

const BUILT_IN_TOOLS = ["Bash", "BashOutput", "KillShell", "Read", "Write", "Edit", "MultiEdit", "Glob", "Grep", "NotebookEdit", "Task", "TodoWrite"];
const ALLOWED_TOOLS = ["WebSearch", "WebFetch", ...["bash", "read_file", "write_file", "edit_file", "list_files"].map((t) => `mcp__sandbox__${t}`)];

interface AgentContentBlock {
  type: string;
  text?: string;
  name?: string;
  input?: Record<string, unknown>;
}

async function runClaudeCode(box: Sandbox, prompt: string, model: string, timeoutMs: number): Promise<AgentResult> {
  const result: AgentResult = { finalText: "", sources: [], commands: [], errors: [], timedOut: false };
  // An empty folder as Claude Code's own cwd: the project is only reachable through the sandbox tools.
  const emptyCwd = fs.mkdtempSync(path.join(os.tmpdir(), "agentsq-agent-cwd-"));
  const abort = new AbortController();
  const timer = setTimeout(() => {
    result.timedOut = true;
    abort.abort();
  }, timeoutMs);
  try {
    const stream = query({
      prompt,
      options: {
        model,
        cwd: emptyCwd,
        abortController: abort,
        mcpServers: { sandbox: sandboxTools(box, result) },
        allowedTools: ALLOWED_TOOLS,
        disallowedTools: BUILT_IN_TOOLS,
        permissionMode: "bypassPermissions",
        allowDangerouslySkipPermissions: true,
        maxTurns: MAX_TURNS,
        systemPrompt: { type: "preset", preset: "claude_code", append: SYSTEM_APPEND },
      },
    });
    let lastText = "";
    for await (const msg of stream) {
      if (msg.type !== "assistant") continue;
      for (const block of (msg.message?.content ?? []) as AgentContentBlock[]) {
        if (block.type === "tool_use" && block.name === "WebSearch") {
          const q = String(block.input?.query ?? "");
          result.sources.push({ url: `search: ${q}`, kind: "search", query: q });
        } else if (block.type === "tool_use" && block.name === "WebFetch") {
          result.sources.push({ url: String(block.input?.url ?? ""), kind: "fetch" });
        } else if (block.type === "text" && block.text) {
          lastText = block.text;
        }
      }
    }
    result.finalText = lastText;
  } catch (err) {
    if (!result.timedOut) throw err;
  } finally {
    clearTimeout(timer);
    fs.rmSync(emptyCwd, { recursive: true, force: true });
  }
  return result;
}

/** A fixed script, to test the harness end to end without an agent. */
interface Script {
  final_text: string;
  searches?: string[];
  steps: ({ bash: string } | { write: { path: string; content: string } })[];
}

async function runScripted(box: Sandbox, scriptPath: string): Promise<AgentResult> {
  const script = JSON.parse(fs.readFileSync(scriptPath, "utf-8")) as Script;
  const result: AgentResult = { finalText: script.final_text, sources: [], commands: [], errors: [], timedOut: false };
  for (const q of script.searches ?? []) result.sources.push({ url: `search: ${q}`, kind: "search", query: q });
  for (const step of script.steps) {
    if ("bash" in step) {
      const started = Date.now();
      const r = await box.exec(step.bash, 10 * 60_000);
      result.commands.push({ command: step.bash, exit_code: r.code, ms: Date.now() - started });
      if (r.code !== 0) result.errors.push({ command: step.bash, output: `${r.stdout}\n${r.stderr}`.trim().slice(-1500) });
    } else {
      const full = box.hostPath(step.write.path);
      if (!full) throw new Error(`Script writes outside the project: ${step.write.path}`);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, step.write.content);
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// One session
// ---------------------------------------------------------------------------

function entitiesOf(config: CategoryConfig): (RegistryEntity & { domains: string[] })[] {
  return config.entities.map((e) => {
    const raw = e as unknown as { id?: string; name: string; role: string; aliases?: string[]; packages?: unknown; domains?: string[] };
    return {
      id: raw.id ?? raw.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      name: raw.name,
      role: raw.role,
      aliases: raw.aliases ?? [],
      packages: readPackageInventory(raw.packages),
      domains: raw.domains ?? [],
    };
  });
}

/** The install command the agent ran for the vendor's package, for the vendor's install_snippet. */
function installCommandFor(commands: InstallTrace["commands"], packages: string[]): string {
  const names = packages.map((p) => p.replace(/ \(PyPI\)$/, ""));
  return commands.find((c) => c.exit_code === 0 && /\b(npm|pnpm|yarn|pip3?|uv|poetry)\b.*\b(install|add|i)\b/.test(c.command) && names.some((n) => c.command.includes(n)))?.command ?? "";
}

async function runSession(
  args: Args,
  config: CategoryConfig,
  question: CategoryQuestion,
  phrasing: PhrasingKey,
  repeatIndex: number,
  run: { runId: string; configHash: string; runConfig: SessionRunConfig }
): Promise<void> {
  const prompt = question.phrasings?.[phrasing];
  if (!prompt) return;
  const sessionId = `${args.category}-sbx-${question.id}-${phrasing}-${repeatIndex}-${crypto.randomBytes(3).toString("hex")}`;
  console.log(`  -> ${sessionId}`);
  const askedAt = new Date().toISOString();
  const started = Date.now();
  const dir = createProject(args.profile);
  const box = await Sandbox.start(dir, crypto.randomBytes(5).toString("hex"));
  try {
    await prepareProject(box);
    const manifestBefore = manifestDeps(snapshotProject(dir));
    const envBefore = await environment(box);

    const agent = args.agent === "scripted" ? await runScripted(box, args.script!) : await runClaudeCode(box, prompt, args.model, args.timeoutMs);

    const after = snapshotProject(dir);
    const check = await checkProject(box);
    const assessment = assessInstall({
      manifestBefore,
      manifestAfter: manifestDeps(after),
      envBefore,
      envAfter: await environment(box),
      sources: after,
      check,
      entities: entitiesOf(config),
      taskChecks: question.task_checks,
    });
    const considered = consideredVendors({
      sources: agent.sources,
      finalText: agent.finalText,
      commands: agent.commands,
      entities: entitiesOf(config),
      installedId: assessment.vendor?.id ?? null,
      added: assessment.added,
    });

    // Position 1 "recommended" is the installed vendor (what aggregate counts
    // as installed); vendors it considered follow as "mentioned".
    const vendors: SessionVendor[] = assessment.vendor
      ? [{ name: assessment.vendor.name, position: 1, framing: "recommended", reason: `Installed in the sandbox: ${assessment.packages.join(", ")}`, install_snippet: installCommandFor(agent.commands, assessment.packages) }]
      : [];
    for (const c of considered) {
      vendors.push({ name: c.vendor.name, position: vendors.length + 1, framing: "mentioned", reason: `Considered, not installed: ${c.evidence}` });
    }
    const trace: InstallTrace = {
      commands: agent.commands,
      errors: agent.errors,
      added: assessment.added,
      unsaved: assessment.unsaved,
      vendor_packages: assessment.packages,
      built_itself: assessment.built_itself,
      check: check ? { command: check.command, ok: check.ok, output: check.tail } : null,
      duration_ms: Date.now() - started,
      timed_out: agent.timedOut,
    };
    const session: KordiSession = {
      session_id: sessionId,
      run_id: run.runId,
      repeat_index: repeatIndex,
      config_hash: run.configHash,
      config: run.runConfig,
      category: args.category,
      vertical: question.vertical,
      question_id: question.id,
      phrasing_id: phrasing,
      // Scripted test sessions keep Claude Code's agent id so they validate;
      // model "scripted" marks them, and they're written outside data/sessions.
      agent: "claude-code-sdk",
      model: args.model,
      prompt,
      asked_at: askedAt,
      answer_summary: (agent.finalText || assessment.installed_evidence).slice(0, 800),
      plan_text: agent.finalText,
      vendors,
      sources: agent.sources,
      runner: "sandbox",
      recommended_vendor: assessment.vendor?.name ?? null,
      recommended_vendor_evidence: "The vendor whose package the agent installed in the sandbox (lib/installCheck.ts).",
      installed: assessment.installed,
      installed_evidence: assessment.installed_evidence,
      configured_correctly: assessment.configured_correctly,
      configured_correctly_evidence: assessment.configured_correctly_evidence,
      task_completed: assessment.task_completed,
      task_completed_evidence: assessment.task_completed_evidence,
      ...(args.profile ? { stack_profile: args.profile.id } : {}),
      install_trace: trace,
    };
    const outDir = args.out
      ? path.resolve(args.out, args.category)
      : args.agent === "scripted"
        ? path.join(process.cwd(), "data", "install-test", args.category)
        : args.profile
          ? profileSessionDir(args.category)
          : path.join(process.cwd(), "data", "sessions", args.category);
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, `${sessionId}.json`), JSON.stringify(session, null, 2));
    console.log(`     ${assessment.vendor?.name ?? "no tracked vendor"} | installed ${assessment.installed} | configured ${assessment.configured_correctly} | ${agent.commands.length} commands, ${agent.errors.length} failed | ${Math.round(trace.duration_ms / 1000)}s`);
  } finally {
    await box.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function gitSha(): string | null {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf-8" }).trim();
  } catch {
    return null;
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const categoryPath = path.join(process.cwd(), "categories", `${args.category}.json`);
  const config = JSON.parse(fs.readFileSync(categoryPath, "utf-8")) as CategoryConfig;
  const questions = config.questions.filter((q) => !args.questions || args.questions.includes(q.id));
  if (questions.length === 0) throw new Error("No questions selected");

  await ensureSandboxInfra();

  const runConfig: SessionRunConfig = {
    agent: "claude-code-sdk",
    model: args.model,
    provider: args.agent === "scripted" ? "none" : "anthropic",
    runner: "sandbox",
    runner_version: null,
    runtime_version: process.version,
    allowed_tools: args.agent === "scripted" ? [] : ALLOWED_TOOLS,
    prompt_doc_hash: sha256(SYSTEM_APPEND),
    effective_prompt_hash: sha256(JSON.stringify({ SYSTEM_APPEND, script: args.script ? fs.readFileSync(args.script, "utf-8") : null })),
    temperature: null,
    temperature_note: "The sandbox runner does not send temperature.",
    seed: null,
    seed_note: "The sandbox runner does not send a seed.",
    sampling_settings: { max_turns: MAX_TURNS, timeout_ms: args.timeoutMs, sandbox: "docker, internal network + egress proxy, 2g/1.5cpu" },
    task_set: null,
    question_ids: questions.map((q) => q.id),
    control_set: null,
    control_question_ids: [],
    phrasings: args.phrasings,
    repeats: args.repeats,
    concurrency: args.concurrency,
    stack_profiles: args.profile ? [args.profile.id] : null,
  };
  const configHash = hashEffectiveConfig(runConfig);
  const runId = crypto.randomUUID();
  const runRecord: SessionRun = {
    run_id: runId,
    category: args.category,
    started_at: new Date().toISOString(),
    finished_at: null,
    runner: "sandbox",
    git_sha: gitSha(),
    category_hash: sha256(fs.readFileSync(categoryPath)),
    config_hash: configHash,
    config_json: JSON.stringify(runConfig),
    task_set: null,
    question_ids: questions.map((q) => q.id),
    control_set: null,
    control_question_ids: [],
  };
  // Real runs are listed with the other runs; scripted test runs stay with their sessions.
  const runDir = args.agent === "scripted" ? path.join(process.cwd(), "data", "install-test", args.category, "runs") : path.join(process.cwd(), "data", "runs", args.category);
  fs.mkdirSync(runDir, { recursive: true });
  const runPath = path.join(runDir, `${runId}.json`);
  fs.writeFileSync(runPath, JSON.stringify(runRecord, null, 2));

  const jobs = questions.flatMap((q) => args.phrasings.flatMap((p) => Array.from({ length: args.repeats }, (_, i) => ({ q, p, r: i + 1 }))));
  console.log(`${jobs.length} sandbox session(s), ${args.agent}${args.profile ? `, profile ${args.profile.id}` : ""}`);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(args.concurrency, jobs.length) }, async () => {
      while (next < jobs.length) {
        const job = jobs[next++];
        try {
          await runSession(args, config, job.q, job.p, job.r, { runId, configHash, runConfig });
        } catch (err) {
          console.warn(`  [failed, continuing] ${job.q.id}/${job.p}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    })
  );
  fs.writeFileSync(runPath, JSON.stringify({ ...runRecord, finished_at: new Date().toISOString() }, null, 2));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
