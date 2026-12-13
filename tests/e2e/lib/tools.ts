// Command, worktree, SQLite and fake-provider helpers shared by the scenario
// tests. All command output is captured for the secret-leak scan.
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import Database from "better-sqlite3";
import { env, ENV_FILE, loadStagingEnv, optionalEnv, ROOT } from "./env";
import { ARTIFACT_DIR, capture } from "./secrets";

export const WORKTREES = path.join(ARTIFACT_DIR, "worktrees");

/** Env for child processes: the e2e env file, minus anything the caller
 *  strips (e.g. Supabase vars for the SQLite-only baseline). */
export function childEnv(opts: { withoutSupabase?: boolean; extra?: Record<string, string> } = {}): NodeJS.ProcessEnv {
  loadStagingEnv();
  const base: NodeJS.ProcessEnv = { ...process.env, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_TELEMETRY: "1" };
  delete base.NODE_OPTIONS;
  delete base.NODE_TEST_CONTEXT; // else nested node --test reports to us in binary, not text
  delete base.INTEGRATION_ENCRYPTION_KEY;
  // A run started inside a Claude Code session inherits its settings; the
  // runner's own Claude Code must not pick them up.
  for (const key of Object.keys(base)) if (key === "CLAUDECODE" || key.startsWith("CLAUDE_CODE_")) delete base[key];
  if (opts.withoutSupabase) {
    for (const key of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"]) delete base[key];
  }
  return { ...base, ...(opts.extra ?? {}) };
}

export function sh(cmd: string, args: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv; label?: string; allowFail?: boolean } = {}) {
  const res = spawnSync(cmd, args, { cwd: opts.cwd ?? ROOT, env: opts.env ?? childEnv(), encoding: "utf-8", maxBuffer: 64 * 1024 * 1024 });
  const out = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  capture(`cmd ${opts.label ?? cmd + " " + args.slice(0, 3).join(" ")} -> ${res.status}`, out);
  if (res.status !== 0 && !opts.allowFail) throw new Error(`${cmd} ${args.join(" ")} exited ${res.status}:\n${out.slice(-2000)}`);
  return { status: res.status, out };
}

/** A detached worktree at `ref`, sharing this checkout's node_modules, with
 *  a fresh SQLite file (data/kordi.db is per-worktree). */
export function worktree(name: string, ref: string, { fresh = false } = {}): string {
  const dir = path.join(WORKTREES, name);
  // A worktree left from an earlier run may be on another commit; rebuild it
  // so the scenario tests the code it was asked to.
  const stale = () => {
    try {
      const at = execFileSync("git", ["rev-parse", "HEAD"], { cwd: dir, encoding: "utf-8" }).trim();
      const want = execFileSync("git", ["rev-parse", `${ref}^{commit}`], { cwd: ROOT, encoding: "utf-8" }).trim();
      return at !== want;
    } catch {
      return true;
    }
  };
  if ((fresh || stale()) && fs.existsSync(dir)) {
    execFileSync("git", ["worktree", "remove", "--force", dir], { cwd: ROOT });
  }
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(WORKTREES, { recursive: true });
    execFileSync("git", ["worktree", "add", "--detach", dir, ref], { cwd: ROOT, stdio: "ignore" });
    fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(dir, "node_modules"));
  }
  return dir;
}

export function headSha(): string {
  return execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf-8" }).trim();
}

export function tsx(cwd: string, script: string, args: string[], opts: { withoutSupabase?: boolean; label?: string; allowFail?: boolean } = {}) {
  return sh(path.join(ROOT, "node_modules", ".bin", "tsx"), [script, ...args], {
    cwd,
    env: childEnv({ withoutSupabase: opts.withoutSupabase }),
    label: opts.label ?? `${script} ${args.join(" ")}`,
    allowFail: opts.allowFail,
  });
}

export function sqlite(dir: string) {
  return new Database(path.join(dir, "data", "kordi.db"), { readonly: true });
}

export function runManifests(dir: string, category: string): Array<Record<string, any>> {
  const runsDir = path.join(dir, "data", "runs", category);
  if (!fs.existsSync(runsDir)) return [];
  return fs.readdirSync(runsDir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(fs.readFileSync(path.join(runsDir, f), "utf-8")));
}

export function sessionsForRun(dir: string, category: string, runId: string): Array<Record<string, any>> {
  const sessionsDir = path.join(dir, "data", "sessions", category);
  return fs.readdirSync(sessionsDir).filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(fs.readFileSync(path.join(sessionsDir, f), "utf-8")))
    .filter((s) => s.run_id === runId);
}

/** Runs runner/run.ts in `dir` and returns the new run manifest + stdout. */
export function runRunner(dir: string, category: string, args: string[], label: string) {
  const before = new Set(runManifests(dir, category).map((r) => r.run_id));
  const { out } = tsx(dir, "runner/run.ts", ["--category", category, "--phrasings", "a", "--concurrency", "2", ...args], { label });
  const created = runManifests(dir, category).filter((r) => !before.has(r.run_id));
  if (created.length !== 1) throw new Error(`expected 1 new run manifest, found ${created.length}`);
  return { run: created[0], out };
}

export function psql(sql: string): string {
  return sh("psql", [env("SUPABASE_DB_URL"), "-v", "ON_ERROR_STOP=1", "-tAc", sql], { label: "psql" }).out.trim();
}

export function psqlFile(file: string) {
  return sh("psql", [env("SUPABASE_DB_URL"), "-v", "ON_ERROR_STOP=1", "-q", "-f", file], { label: `psql -f ${path.basename(file)}` });
}

export async function providerState(): Promise<any> {
  const res = await fetch(`http://127.0.0.1:${env("MOCK_PROVIDERS_PORT")}/__state`);
  return res.json();
}

export async function anthropicCalls(): Promise<Array<{ model: string; kind: string }>> {
  const res = await fetch(`http://127.0.0.1:${env("MOCK_ANTHROPIC_PORT")}/__calls`);
  return res.json() as Promise<Array<{ model: string; kind: string }>>;
}

export function services(action: "restart-app", flag?: "--encrypted") {
  sh("bash", [path.join(ROOT, "tests", "e2e", "services.sh"), action, ...(flag ? [flag] : [])], {
    env: { ...process.env, E2E_ENV_FILE: path.basename(ENV_FILE) },
    label: `services ${action} ${flag ?? ""}`,
  });
}

export function sessionEstimate(label: string, sessions: number) {
  const mode = optionalEnv("E2E_MODE") === "mock" ? "mock LLM, $0" : "REAL LLM SPEND";
  console.log(`  [estimate] ${label}: ${sessions} agent session(s) (${mode})`);
}

/** Evidence recorder: every test appends structured rows that the report
 *  generator turns into docs/test-reports/p01-t05-e2e.md. */
export function evidence(scenario: string, data: Record<string, unknown>) {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  fs.appendFileSync(path.join(ARTIFACT_DIR, "evidence.jsonl"), JSON.stringify({ scenario, at: new Date().toISOString(), ...data }) + "\n");
}
