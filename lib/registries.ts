/** Package registry coverage (P-09): which registries agents open while
 *  answering, whose packages they find there, and where the brand is
 *  missing.
 *
 *  Pure functions only - scripts/aggregate.ts loads the sources and writes
 *  the result to metrics_cache under "registries". A brand's published
 *  packages come from the optional `packages` map on each entity in
 *  categories/<slug>.json, e.g. { "npm": ["cloudinary"], "github": ["cloudinary"] }. */

export type RegistryId =
  | "github"
  | "npm"
  | "pypi"
  | "crates"
  | "go"
  | "rubygems"
  | "pub"
  | "nuget"
  | "packagist"
  | "maven"
  | "cocoapods"
  | "swiftpm"
  | "hex"
  | "docker"
  | "mcp";

export interface RegistryInfo {
  id: RegistryId;
  name: string;
  /** Languages or ecosystems that install from this registry. */
  languages: string[];
  hosts: string[];
  /** The smallest step a developer takes to pull a package in, with
   *  {name} standing for the package. Null where there's no one-line install. */
  install: string | null;
}

export const REGISTRIES: RegistryInfo[] = [
  { id: "github", name: "GitHub", languages: ["Any"], hosts: ["github.com", "raw.githubusercontent.com"], install: null },
  { id: "npm", name: "npm", languages: ["JavaScript", "TypeScript"], hosts: ["npmjs.com", "registry.npmjs.org"], install: "npm install {name}" },
  { id: "pypi", name: "PyPI", languages: ["Python"], hosts: ["pypi.org", "pypi.python.org"], install: "pip install {name}" },
  { id: "crates", name: "crates.io", languages: ["Rust"], hosts: ["crates.io", "docs.rs", "lib.rs"], install: "cargo add {name}" },
  { id: "go", name: "Go packages", languages: ["Go"], hosts: ["pkg.go.dev"], install: "go get {name}" },
  { id: "rubygems", name: "RubyGems", languages: ["Ruby"], hosts: ["rubygems.org"], install: "gem install {name}" },
  { id: "pub", name: "pub.dev", languages: ["Dart", "Flutter"], hosts: ["pub.dev"], install: "flutter pub add {name}" },
  { id: "nuget", name: "NuGet", languages: ["C#", ".NET"], hosts: ["nuget.org"], install: "dotnet add package {name}" },
  { id: "packagist", name: "Packagist", languages: ["PHP"], hosts: ["packagist.org"], install: "composer require {name}" },
  { id: "maven", name: "Maven Central", languages: ["Java", "Kotlin"], hosts: ["central.sonatype.com", "mvnrepository.com", "search.maven.org"], install: null },
  { id: "cocoapods", name: "CocoaPods", languages: ["Swift", "Objective-C"], hosts: ["cocoapods.org"], install: "pod '{name}'" },
  { id: "swiftpm", name: "Swift Package Index", languages: ["Swift"], hosts: ["swiftpackageindex.com"], install: null },
  { id: "hex", name: "Hex", languages: ["Elixir", "Erlang"], hosts: ["hex.pm"], install: null },
  { id: "docker", name: "Docker Hub", languages: ["Containers"], hosts: ["hub.docker.com"], install: "docker pull {name}" },
  { id: "mcp", name: "MCP registries", languages: ["MCP"], hosts: ["smithery.ai", "mcp.so", "glama.ai", "registry.modelcontextprotocol.io"], install: null },
];

const REGISTRY_BY_ID = new Map(REGISTRIES.map((r) => [r.id, r]));

export function registryInfo(id: RegistryId): RegistryInfo {
  return REGISTRY_BY_ID.get(id)!;
}

export function installCommand(id: RegistryId, name: string): string | null {
  const template = registryInfo(id).install;
  return template ? template.replace("{name}", name) : null;
}

export interface RegistryHit {
  registry: RegistryId;
  /** The package (or owner/repo on GitHub) the page is about; null for
   *  search, listing and home pages. */
  package: string | null;
}

// GitHub paths that are site pages, not an owner.
const GITHUB_RESERVED = new Set([
  "search", "topics", "marketplace", "features", "login", "join", "settings", "explore", "sponsors",
  "collections", "trending", "orgs", "about", "pricing", "enterprise", "notifications", "apps", "readme",
]);

function segments(pathname: string): string[] {
  return pathname.split("/").filter(Boolean).map((s) => decodeURIComponent(s));
}

function hostMatches(host: string, key: string): boolean {
  return host === key || host.endsWith(`.${key}`);
}

/** Recognises a registry page and the package it is about. Returns null for
 *  URLs that aren't on a known registry. */
export function parseRegistryUrl(rawUrl: string): RegistryHit | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const registry = REGISTRIES.find((r) => r.hosts.some((h) => hostMatches(host, h)));
  if (!registry) return null;
  const parts = segments(url.pathname);
  const hit = (pkg: string | null | undefined): RegistryHit => ({ registry: registry.id, package: pkg ? pkg : null });

  switch (registry.id) {
    case "github": {
      if (parts.length === 0 || GITHUB_RESERVED.has(parts[0].toLowerCase())) return hit(null);
      const [owner, repo] = parts;
      return hit(repo ? `${owner}/${repo}`.toLowerCase() : owner.toLowerCase());
    }
    case "npm": {
      // npmjs.com/package/<name> or registry.npmjs.org/<name>[/<version>]
      const rest = host === "registry.npmjs.org" ? parts : parts[0] === "package" ? parts.slice(1) : [];
      if (rest.length === 0) return hit(null);
      return hit(rest[0].startsWith("@") && rest[1] ? `${rest[0]}/${rest[1]}` : rest[0]);
    }
    case "pypi":
      return hit(parts[0] === "project" || parts[0] === "pypi" ? parts[1]?.toLowerCase() : null);
    case "crates":
      if (host === "docs.rs") return hit(parts[0] === "crate" ? parts[1] : parts[0]);
      return hit(parts[0] === "crates" ? parts[1] : null);
    case "go":
      // pkg.go.dev/<module path>[@version] - the module path is the package.
      return hit(parts[0] && !["search", "about", "std"].includes(parts[0]) ? parts.join("/").split("@")[0] : null);
    case "rubygems":
      return hit(parts[0] === "gems" ? parts[1] : null);
    case "pub":
      return hit(parts[0] === "packages" ? parts[1] : null);
    case "nuget":
      return hit(parts[0] === "packages" ? parts[1]?.toLowerCase() : null);
    case "packagist":
      return hit(parts[0] === "packages" && parts[2] ? `${parts[1]}/${parts[2]}`.toLowerCase() : null);
    case "maven":
      // central.sonatype.com/artifact/<group>/<artifact>, mvnrepository.com/artifact/<group>/<artifact>
      return hit(parts[0] === "artifact" && parts[2] ? `${parts[1]}:${parts[2]}` : null);
    case "cocoapods":
      return hit(parts[0] === "pods" ? parts[1] : null);
    case "swiftpm":
      return hit(parts[1] ? `${parts[0]}/${parts[1]}`.toLowerCase() : null);
    case "hex":
      return hit(parts[0] === "packages" ? parts[1] : null);
    case "docker":
      if (parts[0] === "_") return hit(parts[1]);
      return hit(parts[0] === "r" && parts[2] ? `${parts[1]}/${parts[2]}` : null);
    case "mcp": {
      // smithery.ai/server/<id>, mcp.so/server/<id>, glama.ai/mcp/servers/<id>
      const at = parts.findIndex((p) => p === "server" || p === "servers");
      return hit(at >= 0 && parts[at + 1] ? parts.slice(at + 1).join("/") : null);
    }
  }
}

/** An entity's published packages, keyed by registry. GitHub entries may be
 *  an owner ("cloudinary") or a repository ("cloudinary/cloudinary_gem"). */
export type PackageInventory = Partial<Record<RegistryId, string[]>>;

export interface RegistryEntity {
  id: string;
  name: string;
  role: string;
  aliases: string[];
  packages: PackageInventory;
}

export interface PackageOwner {
  entity: RegistryEntity;
  /** "inventory" when the package is listed for the entity in the category
   *  file; "name" when it was matched from the package name alone, which
   *  also catches community packages built around the product. */
  via: "inventory" | "name";
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function inInventory(registry: RegistryId, pkg: string, listed: string[]): boolean {
  const name = pkg.toLowerCase();
  return listed.some((entry) => {
    const e = entry.toLowerCase();
    // An owner entry covers every repository under it; a Go module covers its subpackages.
    if (registry === "github" || registry === "go") return name === e || name.startsWith(`${e}/`);
    return name === e;
  });
}

/** Name tokens that identify an entity's packages: its name and its
 *  single-word aliases, with punctuation dropped ("api.video" -> "apivideo"). */
function entityTokens(entity: RegistryEntity): string[] {
  const tokens = [entity.name, ...entity.aliases].filter((a) => !/\s/.test(a.trim())).map(normalize).filter(Boolean);
  return [...new Set(tokens)];
}

function nameMatches(pkg: string, tokens: string[]): boolean {
  // An npm scope, GitHub owner or Maven group equal to a token is a strong
  // signal at any length ("@mux/mux-node"). Otherwise split names like
  // "imagekit-developer/imagekit-go" into words and also accept an owner
  // that starts with the token ("muxinc"), but only for tokens of four or
  // more characters - "aws" or "mux" would match too many unrelated names.
  const hasOwner = /[/:]/.test(pkg);
  const owner = normalize(pkg.split(/[/:]/)[0]);
  const words = pkg.toLowerCase().split(/[@/:._-]+/).filter(Boolean).map(normalize);
  return tokens.some(
    (t) => (hasOwner && owner === t) || (t.length >= 4 && (words.includes(t) || owner.startsWith(t)))
  );
}

/** Works out whose package a registry page is about. The inventory wins over
 *  a name match, and the brand wins a tie, so "cloudinary-imagekit-compare"
 *  style names don't get pinned on a competitor. */
export function findPackageOwner(registry: RegistryId, pkg: string, entities: RegistryEntity[]): PackageOwner | null {
  const ordered = [...entities].sort((a, b) => (a.role === "brand" ? -1 : 0) - (b.role === "brand" ? -1 : 0));
  for (const entity of ordered) {
    const listed = entity.packages[registry] ?? [];
    if (listed.length > 0 && inInventory(registry, pkg, listed)) return { entity, via: "inventory" };
  }
  for (const entity of ordered) {
    if (nameMatches(pkg, entityTokens(entity))) return { entity, via: "name" };
  }
  return null;
}

export interface RegistrySource {
  session_id: string;
  url: string;
  cited_in_answer: number;
}

export interface RegistryPackageMetrics {
  package: string;
  url: string;
  entity_id: string | null;
  entity_name: string | null;
  role: string | null;
  via: "inventory" | "name" | null;
  n_sessions: number;
  cited: boolean;
}

export interface RegistryMetrics {
  registry: RegistryId;
  name: string;
  languages: string[];
  n_sessions: number;
  pct_sessions: number;
  n_pages: number;
  pct_cited: number;
  /** The brand's packages listed in the category file for this registry. */
  brand_listed: { package: string; install: string | null }[];
  /** Sessions that opened one of the brand's packages here. */
  brand_sessions: number;
  brand_cited_sessions: number;
  rivals: { entity_id: string; entity_name: string; n_sessions: number }[];
  /** Most-opened packages, up to ten. */
  packages: RegistryPackageMetrics[];
}

export type RegistryGapKind = "listed_not_reached" | "rival_found_brand_missed" | "not_listed";

export interface RegistryGap {
  registry: RegistryId;
  kind: RegistryGapKind;
  message: string;
}

export interface RegistryCoverage {
  /** True when the brand has a `packages` map in the category file - without
   *  it, gaps that depend on knowing what the brand publishes are skipped. */
  inventory_configured: boolean;
  registries: RegistryMetrics[];
  gaps: RegistryGap[];
}

function sessionsWith(rows: { session_id: string }[]): Set<string> {
  return new Set(rows.map((r) => r.session_id));
}

/** Summarises registry visits across a category's sessions. Every registry
 *  agents opened is listed, plus every registry the brand publishes to even
 *  if no agent went there, since that absence is the finding. */
export function computeRegistryCoverage(
  sources: RegistrySource[],
  totalSessions: number,
  entities: RegistryEntity[]
): RegistryCoverage {
  const brand = entities.find((e) => e.role === "brand") ?? null;
  const visits = new Map<RegistryId, (RegistrySource & { hit: RegistryHit })[]>();
  for (const source of sources) {
    const hit = parseRegistryUrl(source.url);
    if (!hit) continue;
    const rows = visits.get(hit.registry) ?? [];
    rows.push({ ...source, hit });
    visits.set(hit.registry, rows);
  }

  const brandRegistries = Object.entries(brand?.packages ?? {})
    .filter(([, listed]) => (listed ?? []).length > 0)
    .map(([id]) => id as RegistryId);
  const ids = [...new Set([...visits.keys(), ...brandRegistries])].filter((id) => REGISTRY_BY_ID.has(id));

  const registries: RegistryMetrics[] = ids.map((id) => {
    const info = registryInfo(id);
    const rows = visits.get(id) ?? [];
    const sessions = sessionsWith(rows);

    const byPackage = new Map<string, typeof rows>();
    for (const row of rows) {
      if (!row.hit.package) continue;
      const list = byPackage.get(row.hit.package) ?? [];
      list.push(row);
      byPackage.set(row.hit.package, list);
    }
    const packages = [...byPackage.entries()].map(([pkg, pkgRows]) => {
      const owner = findPackageOwner(id, pkg, entities);
      return {
        package: pkg,
        url: pkgRows[0].url,
        entity_id: owner?.entity.id ?? null,
        entity_name: owner?.entity.name ?? null,
        role: owner?.entity.role ?? null,
        via: owner?.via ?? null,
        n_sessions: sessionsWith(pkgRows).size,
        cited: pkgRows.some((r) => r.cited_in_answer === 1),
        rows: pkgRows,
      };
    });

    const brandRows = packages.filter((p) => p.role === "brand").flatMap((p) => p.rows);
    const rivalSessions = new Map<string, { entity_name: string; sessions: Set<string> }>();
    for (const p of packages) {
      if (p.role !== "competitor" || !p.entity_id) continue;
      const entry = rivalSessions.get(p.entity_id) ?? { entity_name: p.entity_name!, sessions: new Set() };
      for (const r of p.rows) entry.sessions.add(r.session_id);
      rivalSessions.set(p.entity_id, entry);
    }

    return {
      registry: id,
      name: info.name,
      languages: info.languages,
      n_sessions: sessions.size,
      pct_sessions: totalSessions > 0 ? sessions.size / totalSessions : 0,
      n_pages: rows.length,
      pct_cited: sessions.size > 0 ? sessionsWith(rows.filter((r) => r.cited_in_answer === 1)).size / sessions.size : 0,
      brand_listed: (brand?.packages[id] ?? []).map((pkg) => ({ package: pkg, install: installCommand(id, pkg) })),
      brand_sessions: sessionsWith(brandRows).size,
      brand_cited_sessions: sessionsWith(brandRows.filter((r) => r.cited_in_answer === 1)).size,
      rivals: [...rivalSessions.entries()]
        .map(([entity_id, r]) => ({ entity_id, entity_name: r.entity_name, n_sessions: r.sessions.size }))
        .sort((a, b) => b.n_sessions - a.n_sessions),
      packages: packages
        .map(({ rows: _rows, ...p }) => p)
        .sort((a, b) => b.n_sessions - a.n_sessions || a.package.localeCompare(b.package))
        .slice(0, 10),
    };
  });

  registries.sort((a, b) => b.n_sessions - a.n_sessions || a.name.localeCompare(b.name));
  const inventoryConfigured = brandRegistries.length > 0;
  return {
    inventory_configured: inventoryConfigured,
    registries,
    gaps: brand ? registryGaps(registries, brand.name, inventoryConfigured) : [],
  };
}

function sessionCount(n: number): string {
  return `${n} session${n === 1 ? "" : "s"}`;
}

/** Turns the coverage into the gaps worth acting on, most serious first:
 *  a rival found where the brand wasn't, then a registry agents use where
 *  the brand publishes nothing, then a published package agents never reach. */
export function registryGaps(registries: RegistryMetrics[], brandName: string, inventoryConfigured: boolean): RegistryGap[] {
  const gaps: RegistryGap[] = [];
  for (const r of registries) {
    const rivals = r.rivals.map((x) => x.entity_name);
    if (r.n_sessions > 0 && r.brand_sessions === 0 && rivals.length > 0) {
      gaps.push({
        registry: r.registry,
        kind: "rival_found_brand_missed",
        message: `Agents opened ${rivals.join(", ")} on ${r.name} in ${sessionCount(r.rivals[0].n_sessions)}${rivals.length > 1 ? " or more" : ""}, but never a ${brandName} package.`,
      });
    }
  }
  if (inventoryConfigured) {
    for (const r of registries) {
      if (r.n_sessions > 0 && r.brand_listed.length === 0 && r.brand_sessions === 0 && r.registry !== "github") {
        gaps.push({
          registry: r.registry,
          kind: "not_listed",
          message: `Agents used ${r.name} (${r.languages.join(", ")}) in ${sessionCount(r.n_sessions)}, and no ${brandName} package is listed there.`,
        });
      }
    }
    for (const r of registries) {
      if (r.n_sessions === 0 && r.brand_listed.length > 0) {
        gaps.push({
          registry: r.registry,
          kind: "listed_not_reached",
          message: `${brandName} publishes ${r.brand_listed.map((p) => p.package).join(", ")} on ${r.name}, but no agent opened ${r.name}.`,
        });
      }
    }
  }
  return gaps;
}

/** Reads the optional `packages` map off a category-file entity, keeping
 *  only known registries and string entries. */
export function readPackageInventory(raw: unknown): PackageInventory {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: PackageInventory = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!REGISTRY_BY_ID.has(key as RegistryId) || !Array.isArray(value)) continue;
    const names = value.filter((v): v is string => typeof v === "string" && v.trim() !== "").map((v) => v.trim());
    if (names.length > 0) out[key as RegistryId] = names;
  }
  return out;
}
