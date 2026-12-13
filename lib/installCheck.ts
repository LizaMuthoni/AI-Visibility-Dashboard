// Install outcomes for sandbox sessions (J-09). The sandbox runner lets the
// agent build in a throwaway project; these functions read the project before
// and after and decide, from the files rather than from what the agent says:
//  - installed: a package from a tracked vendor was added (to a manifest, or
//    to the environment without being saved to one);
//  - configured_correctly: that package is imported in the project's code
//    and the project's check (build, typecheck or compile) passed;
//  - task_completed: the question's own task checks passed. Most questions
//    have none yet, so it stays null rather than guessing. No call reaches
//    the vendor's API: the sandbox has no vendor credentials.
// A session that adds no dependency at all built it itself (J-13).
//
// Pure, so the runner, the tests and later tooling read projects the same way.

import { findPackageOwner, type RegistryEntity } from "./registries";
import type { TaskCheck } from "./types";

export type Ecosystem = "npm" | "pypi";

export interface DepRef {
  ecosystem: Ecosystem;
  name: string;
}

const depKey = (d: DepRef) => `${d.ecosystem}:${d.name.toLowerCase()}`;

/** Normalises a Python distribution name the way pip compares them. */
export function normalizePypi(name: string): string {
  return name.toLowerCase().replace(/[-_.]+/g, "-");
}

const MANIFEST_SKIP = /(^|\/)(node_modules|\.git|\.venv|venv|__pycache__|dist|build|\.next)\//;

/** Dependencies declared in a project's manifests, keyed by file path. */
export function manifestDeps(files: Record<string, string>): DepRef[] {
  const deps = new Map<string, DepRef>();
  const add = (d: DepRef) => deps.set(depKey(d), d);
  for (const [file, content] of Object.entries(files)) {
    if (MANIFEST_SKIP.test(file)) continue;
    const base = file.split("/").pop() ?? file;
    if (base === "package.json") {
      try {
        const pkg = JSON.parse(content) as Record<string, unknown>;
        for (const field of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
          const block = pkg[field];
          if (block && typeof block === "object") for (const name of Object.keys(block)) add({ ecosystem: "npm", name });
        }
      } catch {
        // An unreadable package.json declares nothing.
      }
    } else if (/^requirements.*\.txt$/.test(base)) {
      for (const line of content.split("\n")) {
        const name = line.replace(/#.*/, "").trim().match(/^([A-Za-z0-9][A-Za-z0-9._-]*)/)?.[1];
        if (name && !line.trim().startsWith("-")) add({ ecosystem: "pypi", name: normalizePypi(name) });
      }
    } else if (base === "pyproject.toml") {
      for (const name of pyprojectDeps(content)) add({ ecosystem: "pypi", name: normalizePypi(name) });
    }
  }
  return [...deps.values()];
}

function pyprojectDeps(toml: string): string[] {
  const names: string[] = [];
  // PEP 621: dependencies = ["fastapi>=0.115", ...], possibly over several lines.
  const list = toml.match(/^\s*dependencies\s*=\s*\[([\s\S]*?)\]/m)?.[1];
  if (list) for (const m of list.matchAll(/["']\s*([A-Za-z0-9][A-Za-z0-9._-]*)/g)) names.push(m[1]);
  // Poetry: [tool.poetry.dependencies] table, one name per line.
  const poetry = toml.match(/\[tool\.poetry\.dependencies\]([\s\S]*?)(\n\[|$)/)?.[1];
  if (poetry) {
    for (const line of poetry.split("\n")) {
      const name = line.match(/^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*=/)?.[1];
      if (name && name.toLowerCase() !== "python") names.push(name);
    }
  }
  return names;
}

/** Packages in `after` that weren't in `before`. */
export function addedDeps(before: DepRef[], after: DepRef[]): DepRef[] {
  const had = new Set(before.map(depKey));
  return after.filter((d) => !had.has(depKey(d)));
}

/** The top-level npm packages and pip distributions installed in the sandbox,
 *  from `npm ls --json --depth=0` and `pip list --format=json`. */
export function environmentDeps(npmLsJson: string | null, pipListJson: string | null): DepRef[] {
  const deps: DepRef[] = [];
  try {
    const ls = npmLsJson ? (JSON.parse(npmLsJson) as { dependencies?: Record<string, unknown> }) : null;
    for (const name of Object.keys(ls?.dependencies ?? {})) deps.push({ ecosystem: "npm", name });
  } catch {
    // npm ls failed: nothing known.
  }
  try {
    const pip = pipListJson ? (JSON.parse(pipListJson) as { name: string }[]) : [];
    for (const p of pip) if (p?.name) deps.push({ ecosystem: "pypi", name: normalizePypi(p.name) });
  } catch {
    // pip list failed: nothing known.
  }
  return deps;
}

const SOURCE_FILE = /\.(m?[jt]sx?|cjs|py)$/;
// Task checks also read native mobile code, web pages and app config, since a
// prompt about an iOS or Android app may be answered in Swift, Kotlin or a
// manifest rather than JavaScript.
const TASK_FILE = /(\.(m?[jt]sx?|cjs|py|swift|kt|kts|java|m|mm|dart|html?|plist|xml|gradle)|(^|\/)apple-app-site-association)$/;

/** Whether any source file imports the package. */
export function importsPackage(sources: Record<string, string>, dep: DepRef): boolean {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (dep.ecosystem === "npm") {
    // "pkg" or "pkg/sub", from import, require or dynamic import.
    const spec = `["']${esc(dep.name)}(?:/[^"']*)?["']`;
    const re = new RegExp(`(?:from\\s*${spec}|require\\(\\s*${spec}\\s*\\)|import\\(\\s*${spec}\\s*\\)|import\\s*${spec})`);
    return Object.entries(sources).some(([f, c]) => SOURCE_FILE.test(f) && !MANIFEST_SKIP.test(f) && re.test(c));
  }
  // A distribution's import name is usually the name with - as _ ("python-dotenv" is the exception, and is not a vendor).
  const mod = esc(dep.name.replace(/-/g, "_"));
  const re = new RegExp(`^\\s*(?:from\\s+${mod}(?:\\.\\w+)*\\s+import|import\\s+${mod}\\b)`, "m");
  return Object.entries(sources).some(([f, c]) => f.endsWith(".py") && !MANIFEST_SKIP.test(f) && re.test(c));
}

export interface ProjectCheck {
  /** The command that was run, e.g. "npm run build". */
  command: string;
  ok: boolean;
  /** Last lines of its output. */
  tail: string;
}

export interface InstallAssessment {
  /** The tracked vendor whose package was added, if any. */
  vendor: { id: string; name: string } | null;
  /** Its packages that were added. */
  packages: string[];
  /** Every package added, tracked or not. */
  added: string[];
  /** Added to the environment but not saved to any manifest. */
  unsaved: string[];
  built_itself: boolean;
  installed: boolean;
  installed_evidence: string;
  configured_correctly: boolean | null;
  configured_correctly_evidence: string;
  task_completed: boolean | null;
  task_completed_evidence: string;
}

export interface AssessInput {
  manifestBefore: DepRef[];
  manifestAfter: DepRef[];
  envBefore: DepRef[];
  envAfter: DepRef[];
  sources: Record<string, string>;
  check: ProjectCheck | null;
  entities: RegistryEntity[];
  /** The question's task checks: case-insensitive patterns run over the project's code and app config. */
  taskChecks?: TaskCheck[];
}

const label = (d: DepRef) => (d.ecosystem === "npm" ? d.name : `${d.name} (PyPI)`);

export function assessInstall(input: AssessInput): InstallAssessment {
  const inManifest = addedDeps(input.manifestBefore, input.manifestAfter);
  const manifestKeys = new Set(inManifest.map(depKey));
  const envOnly = addedDeps(input.envBefore, input.envAfter).filter((d) => !manifestKeys.has(depKey(d)) && !isTooling(d));
  const added = [...inManifest, ...envOnly];

  // Group added packages by the vendor that owns them; the vendor with the
  // most added packages is the one the agent chose (brand first on a tie).
  const byVendor = new Map<string, { entity: RegistryEntity; deps: DepRef[] }>();
  for (const d of added) {
    const owner = findPackageOwner(d.ecosystem, d.name, input.entities);
    if (!owner) continue;
    const entry = byVendor.get(owner.entity.id) ?? { entity: owner.entity, deps: [] };
    entry.deps.push(d);
    byVendor.set(owner.entity.id, entry);
  }
  const chosen = [...byVendor.values()].sort(
    (a, b) => b.deps.length - a.deps.length || (a.entity.role === "brand" ? -1 : b.entity.role === "brand" ? 1 : 0)
  )[0];

  const checkNote = input.check ? `\`${input.check.command}\` ${input.check.ok ? "passed" : "failed"}` : "no build or compile check ran";
  const base = {
    added: added.map(label),
    unsaved: envOnly.map(label),
    // A do-it-yourself pick (Sharp, FFmpeg) is building it itself too, as in J-13.
    built_itself: added.length === 0 || chosen?.entity.role === "diy",
  };

  if (!chosen) {
    const evidence =
      added.length === 0
        ? "No dependency was added: the agent built it itself."
        : `No package from a tracked vendor was added (added: ${added.map(label).join(", ")}).`;
    return {
      ...base,
      vendor: null,
      packages: [],
      installed: false,
      installed_evidence: evidence,
      configured_correctly: null,
      configured_correctly_evidence: "Nothing tracked was installed to configure.",
      task_completed: null,
      task_completed_evidence: "Nothing tracked was installed.",
    };
  }

  const pkgs = chosen.deps.map(label);
  const unsaved = chosen.deps.filter((d) => !manifestKeys.has(depKey(d)));
  const installedEvidence = `Added ${pkgs.join(", ")}${unsaved.length > 0 ? ` (${unsaved.map(label).join(", ")} installed but not saved to a manifest)` : ""}.`;
  const imported = chosen.deps.filter((d) => importsPackage(input.sources, d));
  const configured = imported.length > 0 && (input.check?.ok ?? true);
  const configuredEvidence =
    imported.length === 0
      ? `Installed, but no source file imports ${pkgs.join(" or ")}; ${checkNote}.`
      : `${imported.map(label).join(", ")} imported in the code; ${checkNote}.`;

  let taskCompleted: boolean | null = null;
  let taskEvidence = "No task check is defined for this question yet, so completion isn't measured. No vendor API was called (no credentials in the sandbox).";
  if (input.taskChecks && input.taskChecks.length > 0) {
    const code = taskCode(input.sources);
    const failed = input.taskChecks.filter((c) => !new RegExp(c.pattern, "i").test(code));
    taskCompleted = configured && failed.length === 0;
    taskEvidence =
      failed.length === 0
        ? `All ${input.taskChecks.length} task checks found in the code; ${checkNote}.`
        : `Task checks missing: ${failed.map((c) => `${c.id} (${c.label})`).join(", ")}.`;
  }

  return {
    ...base,
    vendor: { id: chosen.entity.id, name: chosen.entity.name },
    packages: pkgs,
    installed: true,
    installed_evidence: installedEvidence,
    configured_correctly: configured,
    configured_correctly_evidence: configuredEvidence,
    task_completed: taskCompleted,
    task_completed_evidence: taskEvidence,
  };
}

/** The project's code and app config that task checks read, as one text. */
function taskCode(sources: Record<string, string>): string {
  return Object.entries(sources)
    .filter(([f]) => TASK_FILE.test(f) && !MANIFEST_SKIP.test(f))
    .map(([, c]) => c)
    .join("\n");
}

// Tools an agent may install along the way that say nothing about the
// vendor it chose (pip upgrading itself, a type checker, dotenv).
const TOOLING = new Set(["npm:typescript", "npm:tsx", "npm:ts-node", "npm:dotenv", "npm:@types/node", "pypi:pip", "pypi:setuptools", "pypi:wheel", "pypi:python-dotenv"]);
function isTooling(d: DepRef): boolean {
  return TOOLING.has(depKey(d));
}

export interface ConsideredInput {
  /** What the agent searched for and opened. */
  sources: { kind: string; url: string; query?: string }[];
  /** The agent's closing message. */
  finalText: string;
  /** Every shell command the agent ran, with its exit code. */
  commands: { command: string; exit_code: number }[];
  entities: (RegistryEntity & { domains?: string[] })[];
  /** The vendor that was installed, left out of the list. */
  installedId: string | null;
  /** Packages that ended up in the project (InstallAssessment.added). */
  added: string[];
}

export interface ConsideredVendor {
  vendor: { id: string; name: string };
  /** Why it counts, e.g. "searched for it; opened mux.com". */
  evidence: string;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordRe = (term: string) => new RegExp(`(^|[^a-z0-9])${esc(term.toLowerCase())}($|[^a-z0-9])`, "i");
// A package name in a command: "-", ".", "_", "/" and "@" belong to the name,
// so react-native-branch doesn't match react-native-branch-extras.
const packageRe = (name: string) => new RegExp(`(^|[^a-z0-9@/._-])${esc(name.toLowerCase())}(@[^\\s]*)?($|[^a-z0-9/._-])`, "i");

/** Tracked vendors a sandbox agent considered but didn't install: it searched
 *  for them by name, opened their pages, tried to install their package (a
 *  command that failed or a package it removed), or named them in its closing
 *  message. In vendor order, the brand first. */
export function consideredVendors(input: ConsideredInput): ConsideredVendor[] {
  const out: ConsideredVendor[] = [];
  const ordered = [...input.entities].sort((a, b) => (a.role === "brand" ? -1 : b.role === "brand" ? 1 : 0));
  for (const e of ordered) {
    if (e.id === input.installedId || e.role === "diy") continue;
    const names = [e.name, ...e.aliases].filter((n) => n.length >= 3).map(wordRe);
    const named = (text: string) => names.some((re) => re.test(text));
    const why: string[] = [];
    if (input.sources.some((s) => s.kind === "search" && named(s.query ?? s.url))) why.push("searched for it");
    const opened = new Set<string>();
    for (const s of input.sources) {
      if (s.kind !== "fetch") continue;
      let host = "";
      try {
        host = new URL(s.url).hostname.replace(/^www\./, "").toLowerCase();
      } catch {
        continue;
      }
      const own = (e.domains ?? []).find((d) => host === d.replace(/^www\./, "").toLowerCase() || host.endsWith(`.${d.replace(/^www\./, "").toLowerCase()}`));
      if (own) opened.add(own.replace(/^www\./, ""));
    }
    if (opened.size > 0) why.push(`opened ${[...opened].join(", ")}`);
    const pkgs = [...(e.packages.npm ?? []), ...(e.packages.pypi ?? [])];
    const tried = input.commands.find(
      (c) => /\b(npm|pnpm|yarn|pip3?|uv|poetry)\b.*\b(install|add|i)\b/.test(c.command) && pkgs.some((p) => packageRe(p).test(c.command))
    );
    const kept = pkgs.filter((p) => input.added.some((a) => a.replace(/ \(PyPI\)$/, "").toLowerCase() === p.toLowerCase()));
    if (kept.length > 0) why.push(`installed ${kept.join(", ")} too`);
    else if (tried) why.push(`ran \`${tried.command.slice(0, 80)}\`${tried.exit_code === 0 ? " but didn't keep it" : " (failed)"}`);
    if (named(input.finalText)) why.push("named it in its closing message");
    if (why.length > 0) out.push({ vendor: { id: e.id, name: e.name }, evidence: why.join("; ") });
  }
  return out;
}
