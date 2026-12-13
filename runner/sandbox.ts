// Docker helpers for the J-09 install sandbox (runner/run-install.ts).
//
// Each session gets a fresh container from runner/sandbox/Dockerfile with the
// session's project folder mounted at /work. The container sits on an
// internal network with no route out; its only way to the internet is the
// egress proxy (runner/sandbox/proxy.mjs), which allows public addresses on
// ports 80 and 443 and refuses this machine and private ranges. Limits: 2 GB
// of memory, 1.5 CPUs, 512 processes, no Linux capabilities. The container
// runs as the host user so the files it writes stay readable here, and it is
// removed when the session ends.
//
// Needs Docker. Set DOCKER_HOST if the Docker socket isn't the default one.

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const SANDBOX_IMAGE = "agentsq-sandbox:1";
export const SANDBOX_NETWORK = "agentsq-sandbox-net";
export const PROXY_CONTAINER = "agentsq-sandbox-proxy";
const PROXY_IMAGE = "node:22-bookworm-slim";
const PROXY_URL = "http://proxy:3128";
const SANDBOX_DIR = path.join(process.cwd(), "runner", "sandbox");
/** Output kept from each command, from the end. */
export const OUTPUT_LIMIT = 20000;

export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

const tail = (s: string, n = OUTPUT_LIMIT) => (s.length > n ? `[...cut ${s.length - n} characters]\n${s.slice(-n)}` : s);

export function docker(args: string[], opts: { timeoutMs?: number; input?: string } = {}): Promise<ExecResult> {
  return new Promise((resolve) => {
    const child = spawn("docker", args, { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          child.kill("SIGKILL");
        }, opts.timeoutMs)
      : null;
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      resolve({ code: code ?? (timedOut ? 124 : 1), stdout: tail(stdout), stderr: tail(stderr), timedOut });
    });
    child.on("error", (err) => {
      if (timer) clearTimeout(timer);
      resolve({ code: 127, stdout: "", stderr: err.message, timedOut: false });
    });
    if (opts.input) child.stdin.write(opts.input);
    child.stdin.end();
  });
}

async function must(args: string[], what: string, timeoutMs?: number): Promise<string> {
  const r = await docker(args, { timeoutMs });
  if (r.code !== 0) throw new Error(`${what} failed: ${(r.stderr || r.stdout).trim().slice(-500)}`);
  return r.stdout.trim();
}

/** Builds the sandbox image, the internal network and the egress proxy if they're missing. */
export async function ensureSandboxInfra(): Promise<void> {
  if ((await docker(["version", "--format", "{{.Server.Version}}"])).code !== 0) {
    throw new Error("Docker isn't reachable. Start Docker, or set DOCKER_HOST to its socket.");
  }
  if ((await docker(["image", "inspect", SANDBOX_IMAGE])).code !== 0) {
    console.log(`Building ${SANDBOX_IMAGE} (first run only)...`);
    await must(["build", "-t", SANDBOX_IMAGE, SANDBOX_DIR], "Building the sandbox image", 15 * 60_000);
  }
  if ((await docker(["network", "inspect", SANDBOX_NETWORK])).code !== 0) {
    await must(["network", "create", "--internal", SANDBOX_NETWORK], "Creating the sandbox network");
  }
  const running = await docker(["inspect", "-f", "{{.State.Running}}", PROXY_CONTAINER]);
  if (running.stdout.trim() !== "true") {
    if (running.code === 0) await docker(["rm", "-f", PROXY_CONTAINER]);
    await must(
      [
        "run", "-d", "--name", PROXY_CONTAINER, "--restart", "unless-stopped",
        "--memory", "256m", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--user", "node",
        "-v", `${path.join(SANDBOX_DIR, "proxy.mjs")}:/proxy.mjs:ro`,
        PROXY_IMAGE, "node", "/proxy.mjs",
      ],
      "Starting the egress proxy"
    );
    await must(["network", "connect", "--alias", "proxy", SANDBOX_NETWORK, PROXY_CONTAINER], "Connecting the egress proxy");
  }
}

export class Sandbox {
  private constructor(readonly name: string, readonly workDir: string) {}

  /** Starts a container with `workDir` mounted at /work. */
  static async start(workDir: string, id: string): Promise<Sandbox> {
    const name = `agentsq-sbx-${id}`.slice(0, 60);
    const uid = process.getuid?.() ?? 1000;
    const gid = process.getgid?.() ?? 1000;
    const proxyEnv = ["HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"].flatMap((k) => ["-e", `${k}=${PROXY_URL}`]);
    await must(
      [
        "run", "-d", "--rm", "--name", name, "--network", SANDBOX_NETWORK,
        "--memory", "2g", "--cpus", "1.5", "--pids-limit", "512",
        "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
        "--user", `${uid}:${gid}`, ...proxyEnv, "-e", "NO_PROXY=localhost,127.0.0.1",
        "-v", `${workDir}:/work`, "-w", "/work", SANDBOX_IMAGE,
      ],
      "Starting the sandbox"
    );
    const box = new Sandbox(name, workDir);
    await box.exec("mkdir -p $HOME", 10_000);
    return box;
  }

  /** Runs a shell command in /work. */
  exec(command: string, timeoutMs = 5 * 60_000): Promise<ExecResult> {
    return docker(["exec", "-w", "/work", this.name, "bash", "-c", command], { timeoutMs });
  }

  /** The host path for a path inside /work, or null if it points outside it. */
  hostPath(p: string): string | null {
    const rel = p.replace(/^\/work\/?/, "");
    const full = path.resolve(this.workDir, rel);
    return full === this.workDir || full.startsWith(this.workDir + path.sep) ? full : null;
  }

  async stop(): Promise<void> {
    await docker(["rm", "-f", this.name], { timeoutMs: 60_000 });
  }
}

const SNAPSHOT_SKIP = new Set(["node_modules", ".git", ".venv", "venv", "__pycache__", ".next", "dist", "build", ".cache"]);

/** The project's text files (manifests and code), skipping installed packages and build output. */
export function snapshotProject(dir: string, maxFiles = 400, maxBytes = 200_000): Record<string, string> {
  const files: Record<string, string> = {};
  let count = 0;
  const walk = (rel: string) => {
    for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      if (count >= maxFiles) return;
      const r = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!SNAPSHOT_SKIP.has(entry.name)) walk(r);
      } else if (entry.isFile() && /\.(json|toml|txt|cfg|m?[jt]sx?|cjs|py|md|env\.example|ya?ml)$|^\.env\.example$/.test(entry.name)) {
        const full = path.join(dir, r);
        if (fs.statSync(full).size <= maxBytes) {
          files[r] = fs.readFileSync(full, "utf-8");
          count++;
        }
      }
    }
  };
  walk("");
  return files;
}
