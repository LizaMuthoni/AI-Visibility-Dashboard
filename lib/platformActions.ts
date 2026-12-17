/** Where to act first (JA-08): the platforms coding agents read most, who
 *  they installed after reading them, whether the brand's own pages there
 *  were read compared with its top competitor, and one action per platform.
 *
 *  Pure functions only - lib/queries.ts loads the fetched pages, the
 *  install per session and the owners, then calls computePlatformActions. */

import { parseRegistryUrl, registryInfo, type RegistryId } from "./registries";

export interface PlatformRead {
  session_id: string;
  url: string;
  domain: string | null;
}

export interface Owner {
  id: string;
  name: string;
  role: string;
}

export interface Installed {
  entity_id: string | null;
  name: string;
}

export interface PlatformContext {
  brand: { id: string | null; name: string };
  /** Sessions in scope, including ones that read nothing. */
  totalSessions: number;
  /** What each session installed; missing or null = nothing installed. */
  installed: Map<string, Installed | null>;
  /** The vendor that owns a domain (brand or competitor site), if any. */
  ownerOfDomain: (domain: string) => Owner | null;
  /** The vendor that owns a registry package or GitHub owner/repo, if known. */
  ownerOfPackage: (registry: RegistryId, pkg: string) => Owner | null;
  /** Fallback group for any other page, e.g. "docs" / "Docs & references". */
  otherGroup: (domain: string | null) => { id: string; name: string };
  /** SC-08: the scenario (vertical) a session belongs to, to match a competitor page with the brand's own. */
  scenarioOf?: (sessionId: string) => string | null;
}

export type PlatformKind = "yours" | "rivals" | "registry" | "community" | "other";

export interface PlatformAction {
  id: string;
  name: string;
  kind: PlatformKind;
  n_sessions: number;
  pct_sessions: number;
  /** Share of the sessions that read this platform that installed the brand. */
  brand_installed_pct: number;
  /** Who was installed after reading it, most first; "Nothing installed" included. */
  installed_after: { name: string; count: number; is_brand: boolean }[];
  /** Registries only: sessions that read one of the brand's pages there; null elsewhere. */
  brand_sessions: number | null;
  /** The competitor whose pages here were read in the most sessions. */
  top_rival: { name: string; n_sessions: number } | null;
  /** equivalent (competitor sites only): the brand's own page agents read most
   *  for the same scenarios; null when none was read there. */
  top_pages: { url: string; n_sessions: number; owner: string | null; equivalent?: { url: string; n_sessions: number } | null }[];
  /** SC-08: competitor sites only - the brand's page to compare with the top competitor page; null when none was read. */
  equivalent_url: string | null;
  /** What the numbers show, as one or two sentences (the detail behind Fix this). */
  action: string;
  /** SC-07: the action item itself, short and imperative. */
  step: string;
  /** The page the step is about, when there is one. */
  step_url: string | null;
}

// Big community and media sites, named on their own rather than lumped by source type.
const COMMUNITY: { id: string; name: string; hosts: string[] }[] = [
  { id: "stackoverflow", name: "Stack Overflow", hosts: ["stackoverflow.com", "stackexchange.com", "superuser.com", "serverfault.com"] },
  { id: "reddit", name: "Reddit", hosts: ["reddit.com"] },
  { id: "youtube", name: "YouTube", hosts: ["youtube.com", "youtu.be"] },
  { id: "hackernews", name: "Hacker News", hosts: ["news.ycombinator.com"] },
  { id: "devto", name: "DEV", hosts: ["dev.to"] },
  { id: "medium", name: "Medium", hosts: ["medium.com"] },
];

const NOTHING = "Nothing installed";

function host(read: PlatformRead): string {
  let h = read.domain ?? "";
  if (!h) {
    try {
      h = new URL(read.url).hostname;
    } catch {
      h = "";
    }
  }
  return h.toLowerCase().replace(/^www\./, "");
}

function onHost(h: string, key: string): boolean {
  return h === key || h.endsWith(`.${key}`);
}

interface Classified {
  id: string;
  name: string;
  kind: PlatformKind;
  /** Owner of this page, when known; undefined = ownership can't be told on this platform. */
  owner: Owner | null | undefined;
}

function classify(read: PlatformRead, ctx: PlatformContext): Classified {
  const h = host(read);
  const siteOwner = h ? ctx.ownerOfDomain(h) : null;
  if (siteOwner) {
    return siteOwner.role === "brand"
      ? { id: "yours", name: "Your site", kind: "yours", owner: siteOwner }
      : { id: "rivals", name: "Competitor sites", kind: "rivals", owner: siteOwner };
  }
  const hit = parseRegistryUrl(read.url);
  if (hit) {
    const info = registryInfo(hit.registry);
    return { id: hit.registry, name: info.name, kind: "registry", owner: hit.package ? ctx.ownerOfPackage(hit.registry, hit.package) : null };
  }
  const known = COMMUNITY.find((c) => c.hosts.some((k) => onHost(h, k)));
  if (known) return { id: known.id, name: known.name, kind: "community", owner: undefined };
  const group = ctx.otherGroup(read.domain);
  return { id: `tag:${group.id}`, name: group.name, kind: "other", owner: undefined };
}

function short(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
}

function pctText(n: number): string {
  return `${Math.round(n * 100)}%`;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** A source-type group mid-sentence: "Docs & references" reads "docs & references"; "Q&A & community" keeps its capitals. */
function inSentence(name: string): string {
  return /^[A-Z][a-z]/.test(name) ? name[0].toLowerCase() + name.slice(1) : name;
}

/** overall: the brand's install rate across every session, to tell a platform that already works from one that doesn't. */
function actionFor(p: Omit<PlatformAction, "action" | "step" | "step_url" | "equivalent_url">, brand: string, overall: number): string {
  const where = p.kind === "yours" ? "your site" : p.kind === "rivals" ? "competitor sites" : p.kind === "other" ? inSentence(p.name) : p.name;
  const read = `Agents read ${where} in ${plural(p.n_sessions, "session")}`;
  // Above the brand's usual install rate, the page is working: say so, and keep it.
  const working = p.brand_installed_pct > overall;
  const relation = working ? "above" : p.brand_installed_pct === overall ? "the same as" : "below";
  const versusOverall = `${relation} your ${pctText(overall)} overall`;
  const installedText = `installed ${brand} in ${pctText(p.brand_installed_pct)} of them, ${versusOverall}`;
  const winner = p.installed_after.find((w) => w.name !== NOTHING);
  const brandPage = p.top_pages.find((pg) => pg.owner === brand);
  const topPage = brandPage ?? p.top_pages[0];

  switch (p.kind) {
    case "yours":
      return working
        ? `${read} and ${installedText}. Keep the install step on ${short(topPage.url)} as it is, and copy it to the pages that do worse.`
        : `${read} but ${installedText}. Put a copy-paste install step and a working first call at the top of ${short(topPage.url)}.`;
    case "rivals": {
      const eq = p.top_pages[0].equivalent;
      return `${read}${winner && !winner.is_brand ? ` and then installed ${winner.name} ${plural(winner.count, "time")}` : ""}. The competitor page they read most is ${short(p.top_pages[0].url)}: ${
        eq
          ? `compare it with your ${short(eq.url)}, which agents read for the same scenarios, and close what it covers that yours doesn't.`
          : `agents read no ${brand} page for the same scenarios, so publish one that covers it.`
      }`;
    }
    case "registry":
      if (p.brand_sessions === 0 && p.top_rival) {
        return `${read}: ${p.top_rival.name}'s pages in ${plural(p.top_rival.n_sessions, "session")}, yours in none. Publish ${brand} on ${p.name} with an install-ready README, and link it from your docs.`;
      }
      if (p.brand_sessions && p.brand_sessions > 0) {
        const allYours = p.brand_sessions === p.n_sessions;
        const opened = allYours
          ? `Agents read your ${p.name} pages in ${plural(p.n_sessions, "session")}`
          : `${read}, opened your pages there in ${plural(p.brand_sessions, "session")},`;
        return working
          ? `${opened} and ${installedText}. Keep the one-line install and the example at the top of ${short(topPage.url)} up to date.`
          : `${opened} but ${installedText}. Put the one-line install and a short working example at the top of ${short(topPage.url)}.`;
      }
      return `${read}, but none of your pages there. Make sure ${brand} is on ${p.name} and linked from your docs.`;
    default:
      return winner
        ? `${read} and then installed ${winner.is_brand ? brand : winner.name} most often. Start with the page they read most: ${short(p.top_pages[0].url)}.`
        : `${read}. Start with the page they read most: ${short(p.top_pages[0].url)}.`;
  }
}

/** SC-07: one short action per platform, so every row says what to do. */
function stepFor(p: Omit<PlatformAction, "action" | "step" | "step_url" | "equivalent_url">, brand: string, overall: number): { step: string; step_url: string | null } {
  const working = p.brand_installed_pct > overall;
  const brandPage = p.top_pages.find((pg) => pg.owner === brand);
  const topUrl = (brandPage ?? p.top_pages[0])?.url ?? null;
  switch (p.kind) {
    case "yours":
      return working
        ? { step: "Copy this page's install step to your weaker pages", step_url: topUrl }
        : { step: "Put a copy-paste install and first call at the top", step_url: topUrl };
    case "rivals": {
      // Name whoever owns the linked page, not whoever was installed most after reading it.
      const owner = p.top_pages[0]?.owner ?? p.top_rival?.name ?? "this competitor";
      const theirs = owner === "this competitor" ? "this competitor page" : `${owner}'s page`;
      return {
        step: p.top_pages[0]?.equivalent ? `Cover what ${theirs} covers, on your page` : `Publish your own page that covers what ${theirs} does`,
        step_url: p.top_pages[0]?.url ?? null,
      };
    }
    case "registry": {
      // Josh, 16 Dec: GitHub matters most; keep the install line on top and add patches and examples there.
      const github = p.id === "github";
      if (p.brand_sessions === 0 && p.top_rival) return { step: `Publish ${brand} on ${p.name} with an install-ready README`, step_url: null };
      if (p.brand_sessions && p.brand_sessions > 0) {
        if (github) {
          return working
            ? { step: "Keep the one-line install on top; add patches and examples", step_url: topUrl }
            : { step: "Put a one-line install and example at the top of the README", step_url: topUrl };
        }
        return working
          ? { step: "Keep the one-line install and example up to date", step_url: topUrl }
          : { step: "Put a one-line install and example at the top", step_url: topUrl };
      }
      return { step: `List ${brand} on ${p.name} and link it from your docs`, step_url: null };
    }
    case "community":
      return { step: `Post a current ${brand} answer where agents read most`, step_url: p.top_pages[0]?.url ?? null };
    default: {
      // Where the brand already wins after this page, keep it; otherwise get onto it.
      const brandWins = p.installed_after.find((w) => w.name !== NOTHING)?.is_brand ?? false;
      return {
        step: brandWins ? `Keep ${brand} current on the page agents read most` : `Get ${brand} onto the page agents read most`,
        step_url: p.top_pages[0]?.url ?? null,
      };
    }
  }
}

/** Platforms ranked by how many sessions read them. A session counts once per platform. */
export function computePlatformActions(reads: PlatformRead[], ctx: PlatformContext, limit = 6): PlatformAction[] {
  interface Acc {
    c: Classified;
    sessions: Set<string>;
    brandSessions: Set<string>;
    ownerKnown: boolean;
    rivalSessions: Map<string, Set<string>>;
    pages: Map<string, { sessions: Set<string>; owner: string | null }>;
  }
  const byPlatform = new Map<string, Acc>();
  // SC-08: every brand-owned page read, on any platform, by session.
  const brandPages = new Map<string, Set<string>>();

  for (const read of reads) {
    const c = classify(read, ctx);
    if (c.owner?.role === "brand") {
      if (!brandPages.has(read.url)) brandPages.set(read.url, new Set());
      brandPages.get(read.url)!.add(read.session_id);
    }
    let acc = byPlatform.get(c.id);
    if (!acc) {
      acc = { c, sessions: new Set(), brandSessions: new Set(), ownerKnown: false, rivalSessions: new Map(), pages: new Map() };
      byPlatform.set(c.id, acc);
    }
    acc.sessions.add(read.session_id);
    if (c.owner !== undefined) acc.ownerKnown = true;
    if (c.owner?.role === "brand") acc.brandSessions.add(read.session_id);
    if (c.owner && c.owner.role !== "brand") {
      if (!acc.rivalSessions.has(c.owner.name)) acc.rivalSessions.set(c.owner.name, new Set());
      acc.rivalSessions.get(c.owner.name)!.add(read.session_id);
    }
    const page = acc.pages.get(read.url) ?? { sessions: new Set<string>(), owner: c.owner?.name ?? null };
    page.sessions.add(read.session_id);
    acc.pages.set(read.url, page);
  }

  let brandInstalls = 0;
  for (const inst of ctx.installed.values()) if (inst && ctx.brand.id && inst.entity_id === ctx.brand.id) brandInstalls += 1;
  const overall = ctx.totalSessions > 0 ? brandInstalls / ctx.totalSessions : 0;

  /** The brand page to compare with a competitor page: the one agents read most in the same
   *  builds; failing that, the one read most in the same scenarios; ties go to the page read most. */
  const equivalentFor = (pageSessions: Set<string>): { url: string; n_sessions: number } | null => {
    const scenarios = new Set<string>();
    if (ctx.scenarioOf) for (const sid of pageSessions) { const sc = ctx.scenarioOf(sid); if (sc) scenarios.add(sc); }
    const pick = (inScope: (sid: string) => boolean) => {
      let best: { url: string; n_sessions: number; total: number } | null = null;
      for (const [url, sids] of brandPages) {
        const n = [...sids].filter(inScope).length;
        if (n === 0) continue;
        if (!best || n > best.n_sessions || (n === best.n_sessions && sids.size > best.total)) best = { url, n_sessions: n, total: sids.size };
      }
      return best ? { url: best.url, n_sessions: best.n_sessions } : null;
    };
    return pick((sid) => pageSessions.has(sid)) ?? (scenarios.size > 0 ? pick((sid) => scenarios.has(ctx.scenarioOf?.(sid) ?? "")) : null);
  };

  const out: PlatformAction[] = [...byPlatform.values()].map((acc) => {
    const installedCounts = new Map<string, { count: number; is_brand: boolean }>();
    let brandInstalled = 0;
    for (const sid of acc.sessions) {
      const inst = ctx.installed.get(sid) ?? null;
      const isBrand = !!inst && !!ctx.brand.id && inst.entity_id === ctx.brand.id;
      if (isBrand) brandInstalled += 1;
      const name = isBrand ? ctx.brand.name : inst?.name ?? NOTHING;
      const prev = installedCounts.get(name);
      installedCounts.set(name, { count: (prev?.count ?? 0) + 1, is_brand: isBrand });
    }
    const rivals = [...acc.rivalSessions.entries()].map(([name, s]) => ({ name, n_sessions: s.size })).sort((a, b) => b.n_sessions - a.n_sessions);
    const n = acc.sessions.size;
    const base: Omit<PlatformAction, "action" | "step" | "step_url" | "equivalent_url"> = {
      id: acc.c.id,
      name: acc.c.name,
      kind: acc.c.kind,
      n_sessions: n,
      pct_sessions: ctx.totalSessions > 0 ? n / ctx.totalSessions : 0,
      brand_installed_pct: n > 0 ? brandInstalled / n : 0,
      installed_after: [...installedCounts.entries()]
        .map(([name, v]) => ({ name, count: v.count, is_brand: v.is_brand }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 3),
      // Only registries mix the brand's and competitors' pages; site groups are one owner side by definition.
      brand_sessions: acc.c.kind === "registry" && acc.ownerKnown ? acc.brandSessions.size : null,
      top_rival: rivals[0] ?? null,
      top_pages: [...acc.pages.entries()]
        .sort((a, b) => b[1].sessions.size - a[1].sessions.size)
        .slice(0, 3)
        .map(([url, v]) => ({
          url,
          n_sessions: v.sessions.size,
          owner: v.owner,
          ...(acc.c.kind === "rivals" ? { equivalent: equivalentFor(v.sessions) } : {}),
        })),
    };
    return {
      ...base,
      equivalent_url: acc.c.kind === "rivals" ? base.top_pages[0]?.equivalent?.url ?? null : null,
      action: actionFor(base, ctx.brand.name, overall),
      ...stepFor(base, ctx.brand.name, overall),
    };
  });

  // Most-read first; on a tie, where the brand is installed least.
  out.sort((a, b) => b.n_sessions - a.n_sessions || a.brand_installed_pct - b.brand_installed_pct);
  return out.slice(0, limit);
}
