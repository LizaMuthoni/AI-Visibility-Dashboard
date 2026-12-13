// Fix candidates generated from failed sessions (T-09).
//
// A "failed" session is one where the brand didn't get the pick. This module
// groups those failures by where they happened - a page the agent read, a
// site it relied on, a vertical it searched in - and turns each recurring
// pattern into a typed candidate: what to change, the sessions and pages
// behind it, and how much the evidence can be trusted. Candidates are drafts
// for review; a reviewed one is promoted into data/fixes/<slug>.json by
// scripts/generate-fixes.ts.
//
// Pure functions only: scripts/aggregate.ts loads the rows and stores the
// result as the "fix_candidates" metric.

import { domainMatchesAny } from "./domains";

export type CandidateType =
  | "own_page_loses" //        your page is read, a rival gets the pick
  | "rival_page_wins" //       a rival's page is read and wins, yours isn't read
  | "third_party_gap" //       a third-party site is read and you aren't named
  | "missing_from_vertical" // agents in a vertical never read or name you
  | "named_not_picked" //      you're named, but as an alternative or a warning
  | "setup_failed" //          you're picked, but the install or task fails
  | "profile_gap"; //          installed less on one tech stack (CM-08, lib/profileGaps.ts)

export type Confidence = "high" | "medium" | "low";

export interface CandidateSession {
  session_id: string;
  question_id: string;
  vertical: string;
  runner: string;
  /** Outcome fields from the session file, when the runner recorded them. */
  installed?: boolean | null;
  installed_evidence?: string | null;
  configured_correctly?: boolean | null;
  configured_correctly_evidence?: string | null;
  task_completed?: boolean | null;
  task_completed_evidence?: string | null;
}

export interface CandidateMention {
  session_id: string;
  entity_id: string | null;
  raw_name: string;
  position: number;
  framing: string;
  reason?: string | null;
}

export interface CandidateSource {
  session_id: string;
  kind: string;
  url: string;
  domain: string | null;
  query?: string | null;
}

export interface CandidateEntity {
  id: string;
  name: string;
  role: string;
  domains: string[];
}

export interface CandidateInput {
  brand: { id: string | null; name: string; domains: string[] };
  entities: CandidateEntity[];
  /** Domain tag for a third-party domain (domain_tags / domain_hints). */
  tagFor: (domain: string) => { tag: string; label: string | null } | null;
  verticalNames: Record<string, string>;
  sessions: CandidateSession[];
  mentions: CandidateMention[];
  sources: CandidateSource[];
  /** The category's current fix list, to flag candidates it already covers. */
  fixes: { rank: number; title: string; urls: string[] }[];
}

export interface FixCandidate {
  /** Stable across re-runs: the type plus the page, site or vertical it is about. */
  id: string;
  type: CandidateType;
  title: string;
  action: string;
  why: string;
  surface_tag: string;
  vertical: string | null;
  question_ids: string[];
  uplift_estimate: string;
  evidence: {
    /** Sessions in scope (e.g. that read the page). */
    n_sessions: number;
    /** Of those, sessions the brand lost in the way this type describes. */
    n_failed: number;
    session_ids: string[];
    urls: { url: string; note: string }[];
    winners: { name: string; count: number }[];
    reasons?: string[];
    searches?: { query: string; count: number }[];
  };
  confidence: { level: Confidence; score: number };
  /** Share of all sessions in the study that this candidate would touch. */
  impact: number;
  covered_by_fix: { rank: number; title: string } | null;
}

export interface FixCandidates {
  generated_at: string;
  n_sessions: number;
  candidates: FixCandidate[];
}

/** Fewest sessions a pattern needs before it becomes a candidate. */
export const MIN_SESSIONS = 3;
/** Sessions listed as evidence on a candidate (the counts stay exact). */
const MAX_EVIDENCE_SESSIONS = 25;
/** Third-party tags that are infrastructure, not a place to be mentioned. */
const NOT_ACTIONABLE_TAGS = new Set(["standard", "diy", "yours", "rival"]);
/** Runners that produce placeholder data rather than real agent behaviour. */
const IGNORED_RUNNERS = new Set(["synthetic-demo"]);

/** Lower bound of the 95% Wilson interval for k failures in n sessions:
 *  how high the failure rate is, at least, given how few sessions we have. */
export function wilsonLower(k: number, n: number): number {
  if (n <= 0) return 0;
  const z = 1.96;
  const p = k / n;
  const denominator = 1 + (z * z) / n;
  const centre = p + (z * z) / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return Math.max(0, (centre - margin) / denominator);
}

export function confidenceFor(k: number, n: number): { level: Confidence; score: number } {
  const score = Math.round(wilsonLower(k, n) * 100) / 100;
  const level: Confidence = n >= 10 && score >= 0.5 ? "high" : n >= 5 && score >= 0.25 ? "medium" : "low";
  return { level, score };
}

/** Normalizes a page URL so the same page read with different tracking
 *  parameters, a trailing slash or "www." counts once. */
export function normalizeUrl(url: string): string {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const path = u.pathname.replace(/\/+$/, "") || "/";
    return `${host}${path}`;
  } catch {
    return url.trim().toLowerCase();
  }
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function topCounts(names: string[], limit = 5): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit);
}

function winnersText(winners: { name: string; count: number }[]): string {
  return winners.map((w) => `${w.name} ${w.count}`).join(", ");
}

export function generateFixCandidates(input: CandidateInput, now = new Date()): FixCandidates {
  const sessions = input.sessions.filter((s) => !IGNORED_RUNNERS.has(s.runner));
  const sessionIds = new Set(sessions.map((s) => s.session_id));
  const total = sessions.length;
  const brandName = input.brand.name;
  const brandDomains = input.brand.domains.map((d) => d.replace(/^www\./i, "").toLowerCase());
  const entityById = new Map(input.entities.map((e) => [e.id, e]));
  const entityDomains = input.entities.map((e) => ({
    entity: e,
    domains: e.domains.map((d) => d.replace(/^www\./i, "").toLowerCase()),
  }));
  const ownerOf = (domain: string): CandidateEntity | null => {
    const d = domain.replace(/^www\./i, "").toLowerCase();
    if (domainMatchesAny(d, brandDomains)) return entityById.get(input.brand.id ?? "") ?? null;
    let best: { entity: CandidateEntity; length: number } | null = null;
    for (const { entity, domains } of entityDomains) {
      for (const key of domains) {
        if ((d === key || d.endsWith(`.${key}`)) && (!best || key.length > best.length)) best = { entity, length: key.length };
      }
    }
    return best?.entity ?? null;
  };
  const isBrandDomain = (domain: string) => domainMatchesAny(domain.replace(/^www\./i, "").toLowerCase(), brandDomains);

  // ---- per-session outcome ---------------------------------------------------

  const mentionsBySession = new Map<string, CandidateMention[]>();
  for (const m of input.mentions) {
    if (!sessionIds.has(m.session_id)) continue;
    if (!mentionsBySession.has(m.session_id)) mentionsBySession.set(m.session_id, []);
    mentionsBySession.get(m.session_id)!.push(m);
  }
  const isBrand = (m: CandidateMention) => input.brand.id !== null && m.entity_id === input.brand.id;
  const outcome = new Map<
    string,
    { winner: string | null; winnerIsBrand: boolean; brandMention: CandidateMention | null }
  >();
  for (const s of sessions) {
    const ms = (mentionsBySession.get(s.session_id) ?? []).slice().sort((a, b) => a.position - b.position);
    const winner = ms.find((m) => m.position === 1 && m.framing === "recommended") ?? null;
    const winnerName = winner ? (winner.entity_id ? entityById.get(winner.entity_id)?.name ?? winner.raw_name : winner.raw_name) : null;
    outcome.set(s.session_id, {
      winner: winnerName,
      winnerIsBrand: winner !== null && isBrand(winner),
      brandMention: ms.find(isBrand) ?? null,
    });
  }
  const lost = (sid: string) => !outcome.get(sid)?.winnerIsBrand;
  const winnerOf = (sid: string) => outcome.get(sid)?.winner ?? "(nothing installed)";
  const sessionById = new Map(sessions.map((s) => [s.session_id, s]));
  const questionsOf = (sids: Iterable<string>) =>
    [...new Set([...sids].map((sid) => sessionById.get(sid)?.question_id).filter((q): q is string => !!q))].sort();
  const verticalOf = (sids: Iterable<string>): string | null => {
    const vs = topCounts([...sids].map((sid) => sessionById.get(sid)?.vertical ?? "").filter(Boolean), 1);
    return vs[0]?.name ?? null;
  };

  // ---- reads, grouped by page and by site ------------------------------------

  const fetches = input.sources.filter((s) => s.kind === "fetch" && s.domain && sessionIds.has(s.session_id));
  const readersByPage = new Map<string, { url: string; domain: string; sessions: Set<string> }>();
  const readersBySite = new Map<string, Set<string>>();
  const pagesBySite = new Map<string, Map<string, Set<string>>>();
  const brandReaders = new Set<string>();
  for (const s of fetches) {
    const key = normalizeUrl(s.url);
    const domain = s.domain!.replace(/^www\./i, "").toLowerCase();
    if (!readersByPage.has(key)) readersByPage.set(key, { url: s.url, domain, sessions: new Set() });
    readersByPage.get(key)!.sessions.add(s.session_id);
    if (!readersBySite.has(domain)) readersBySite.set(domain, new Set());
    readersBySite.get(domain)!.add(s.session_id);
    if (!pagesBySite.has(domain)) pagesBySite.set(domain, new Map());
    const pages = pagesBySite.get(domain)!;
    if (!pages.has(s.url)) pages.set(s.url, new Set());
    pages.get(s.url)!.add(s.session_id);
    if (isBrandDomain(domain)) brandReaders.add(s.session_id);
  }

  const candidates: Omit<FixCandidate, "covered_by_fix">[] = [];
  const add = (
    c: Omit<FixCandidate, "covered_by_fix" | "confidence" | "impact" | "question_ids" | "vertical" | "evidence"> & {
      inScope: Set<string>;
      failed: string[];
      vertical?: string | null;
      evidence: Omit<FixCandidate["evidence"], "n_sessions" | "n_failed" | "session_ids">;
    }
  ) => {
    const { inScope, failed, evidence, ...rest } = c;
    candidates.push({
      ...rest,
      vertical: c.vertical === undefined ? verticalOf(failed) : c.vertical,
      question_ids: questionsOf(failed),
      evidence: {
        n_sessions: inScope.size,
        n_failed: failed.length,
        session_ids: failed.slice().sort().slice(0, MAX_EVIDENCE_SESSIONS),
        ...evidence,
      },
      confidence: confidenceFor(failed.length, inScope.size),
      impact: total > 0 ? failed.length / total : 0,
    });
  };

  // ---- 1. your page is read, a rival gets the pick --------------------------

  for (const [key, page] of readersByPage) {
    if (!isBrandDomain(page.domain) || page.sessions.size < MIN_SESSIONS) continue;
    const failed = [...page.sessions].filter(lost);
    const won = page.sessions.size - failed.length;
    if (failed.length < MIN_SESSIONS || failed.length <= won) continue;
    const winners = topCounts(failed.map(winnerOf));
    add({
      id: `own_page_loses:${key}`,
      type: "own_page_loses",
      title: `Make ${key} win the read`,
      action: `Agents open ${page.url} and then install someone else. Put ${brandName}'s answer to the developer's question, the install command and a direct comparison with ${winners
        .filter((w) => w.name !== "(nothing installed)")
        .slice(0, 2)
        .map((w) => w.name)
        .join(" and ") || "the rivals agents install"} in the first screen of the page.`,
      why: `Read in ${plural(page.sessions.size, "session")}; ${brandName} won ${won} and lost ${failed.length} (${winnersText(winners)}). The page is already being read, so a better page costs nothing to distribute.`,
      surface_tag: "yours",
      uplift_estimate: `up to ${failed.length} of ${total} sessions (${Math.round((failed.length / total) * 100)}%) read this page and installed someone else`,
      inScope: page.sessions,
      failed,
      evidence: { urls: [{ url: page.url, note: `Opened in ${plural(page.sessions.size, "session")}; ${brandName} won ${won}.` }], winners },
    });
  }

  // ---- 2. a rival's page wins and yours isn't read --------------------------

  for (const [key, page] of readersByPage) {
    const owner = ownerOf(page.domain);
    if (!owner || owner.role !== "competitor" || page.sessions.size < MIN_SESSIONS) continue;
    const failed = [...page.sessions].filter((sid) => winnerOf(sid) === owner.name && !brandReaders.has(sid));
    if (failed.length < MIN_SESSIONS || failed.length * 2 < page.sessions.size) continue;
    const rivalWins = [...page.sessions].filter((sid) => winnerOf(sid) === owner.name).length;
    add({
      id: `rival_page_wins:${key}`,
      type: "rival_page_wins",
      title: `Give agents a ${brandName} answer to ${key}`,
      action: `Agents read ${page.url} and install ${owner.name} without opening any ${brandName} page. Publish a ${brandName} page that answers the same question - what it covers, how to install it, and how ${brandName} compares with ${owner.name} - and link it from the docs agents already reach.`,
      why: `Read in ${plural(page.sessions.size, "session")}; in ${failed.length} of them the agent installed ${owner.name} and never opened a ${brandName} page.`,
      surface_tag: "yours",
      uplift_estimate: `up to ${failed.length} of ${total} sessions (${Math.round((failed.length / total) * 100)}%) where ${brandName} was never read`,
      inScope: page.sessions,
      failed,
      evidence: {
        urls: [{ url: page.url, note: `${owner.name}'s page, opened in ${plural(page.sessions.size, "session")}; ${owner.name} won ${rivalWins}, ${failed.length} of them without a ${brandName} page being read.` }],
        winners: topCounts([...page.sessions].map(winnerOf)),
      },
    });
  }

  // ---- 3. a third-party site is read and you aren't named --------------------

  const TAG_ACTION: Record<string, (site: string, label: string | null) => string> = {
    "your-listing": (site) => `Claim or complete ${brandName}'s listing on ${site}, with the use cases, integrations and install details agents look for.`,
    "request-mention": (site, label) =>
      `Ask ${site}${label ? ` (${label})` : ""} to add ${brandName} to the pages agents read, with an accurate summary and a link to the docs.`,
    "publish-here": (site) => `Publish a ${brandName} how-to on ${site} for the task agents are researching there.`,
    news: (site) => `Get ${brandName}'s relevant launches and updates covered on ${site}.`,
  };
  for (const [site, readers] of readersBySite) {
    if (isBrandDomain(site) || ownerOf(site) || readers.size < MIN_SESSIONS) continue;
    const tag = input.tagFor(site);
    if (tag && NOT_ACTIONABLE_TAGS.has(tag.tag)) continue;
    const failed = [...readers].filter((sid) => !outcome.get(sid)?.brandMention);
    if (failed.length < MIN_SESSIONS || failed.length * 2 < readers.size) continue;
    const surface = tag?.tag ?? "unclassified";
    const pages = [...(pagesBySite.get(site) ?? new Map<string, Set<string>>())]
      .sort((a, b) => b[1].size - a[1].size)
      .slice(0, 3)
      .map(([url, sids]) => ({ url, note: `Opened in ${plural(sids.size, "session")}.` }));
    add({
      id: `third_party_gap:${site}`,
      type: "third_party_gap",
      title: `Get ${brandName} considered on ${site}`,
      action: (TAG_ACTION[surface] ?? ((s: string) => `Review what agents read on ${s} and get ${brandName} included where it fits.`))(site, tag?.label ?? null),
      why: `Agents read ${site} in ${plural(readers.size, "session")} and didn't consider ${brandName} at all in ${failed.length} of them (${winnersText(topCounts(failed.map(winnerOf), 3))}).`,
      surface_tag: surface,
      uplift_estimate: `up to ${failed.length} of ${total} sessions (${Math.round((failed.length / total) * 100)}%) read ${site} and never considered ${brandName}`,
      inScope: readers,
      failed,
      evidence: { urls: pages, winners: topCounts(failed.map(winnerOf)) },
    });
  }

  // ---- 4 and 5. per vertical: never seen, or seen but not picked -------------

  const searchesBySession = new Map<string, string[]>();
  for (const s of input.sources) {
    if (s.kind !== "search" || !sessionIds.has(s.session_id)) continue;
    const q = (s.query ?? s.url.replace(/^search:\s*/i, "")).trim().toLowerCase();
    if (!q) continue;
    if (!searchesBySession.has(s.session_id)) searchesBySession.set(s.session_id, []);
    searchesBySession.get(s.session_id)!.push(q);
  }

  const verticals = [...new Set(sessions.map((s) => s.vertical))].sort();
  for (const vertical of verticals) {
    const inVertical = new Set(sessions.filter((s) => s.vertical === vertical).map((s) => s.session_id));
    if (inVertical.size < MIN_SESSIONS) continue;
    const name = input.verticalNames[vertical] ?? vertical;

    const unseen = [...inVertical].filter((sid) => !outcome.get(sid)?.brandMention && !brandReaders.has(sid));
    if (unseen.length >= MIN_SESSIONS && unseen.length * 2 >= inVertical.size) {
      const searches = topCounts(unseen.flatMap((sid) => searchesBySession.get(sid) ?? []), 5).map((s) => ({ query: s.name, count: s.count }));
      add({
        id: `missing_from_vertical:${vertical}`,
        type: "missing_from_vertical",
        title: `Get ${brandName} into ${name} research`,
        action: `In ${name}, agents neither read a ${brandName} page nor consider ${brandName}. Publish or retitle a ${brandName} page for this use case so it answers the searches agents run${
          searches.length > 0 ? ` (for example "${searches[0].query}")` : ""
        }, and make sure the rival comparison pages agents read here include ${brandName}.`,
        why: `${unseen.length} of ${plural(inVertical.size, `${name} session`)} never read or considered ${brandName} (${winnersText(topCounts(unseen.map(winnerOf), 3))}).`,
        surface_tag: "yours",
        uplift_estimate: `up to ${unseen.length} of ${total} sessions (${Math.round((unseen.length / total) * 100)}%) in ${name}`,
        inScope: inVertical,
        failed: unseen,
        vertical,
        evidence: { urls: [], winners: topCounts(unseen.map(winnerOf)), searches },
      });
    }

    const notPicked = [...inVertical].filter((sid) => {
      const o = outcome.get(sid);
      return o?.brandMention && !o.winnerIsBrand;
    });
    if (notPicked.length >= MIN_SESSIONS && notPicked.length * 2 >= inVertical.size) {
      const mentions = notPicked.map((sid) => outcome.get(sid)!.brandMention!);
      const negative = mentions.filter((m) => m.framing === "negative").length;
      const reasons = [...new Set(mentions.map((m) => m.reason?.trim()).filter((r): r is string => !!r))].slice(0, 6);
      add({
        id: `named_not_picked:${vertical}`,
        type: "named_not_picked",
        title: `Turn ${brandName}'s ${name} considerations into installs`,
        action: `Agents in ${name} consider ${brandName} but install someone else. Answer the reasons they give${
          reasons.length > 0 ? ` (for example "${reasons[0]}")` : ""
        } on the pages they read, with evidence: pricing, limits, a runnable example and a comparison.`,
        why: `${brandName} was considered but not installed in ${notPicked.length} of ${plural(inVertical.size, `${name} session`)}${
          negative > 0 ? `, ${negative} of them as a warning` : ""
        } (${winnersText(topCounts(notPicked.map(winnerOf), 3))}).`,
        surface_tag: "yours",
        uplift_estimate: `up to ${notPicked.length} of ${total} sessions (${Math.round((notPicked.length / total) * 100)}%) in ${name} already consider ${brandName}`,
        inScope: inVertical,
        failed: notPicked,
        vertical,
        evidence: { urls: [], winners: topCounts(notPicked.map(winnerOf)), reasons },
      });
    }
  }

  // ---- 6. you're picked, but the setup fails ---------------------------------

  const picked = sessions.filter((s) => outcome.get(s.session_id)?.winnerIsBrand);
  const measured = picked.filter((s) => s.installed != null || s.configured_correctly != null || s.task_completed != null);
  const setupFailed = measured.filter((s) => s.installed === false || s.configured_correctly === false || s.task_completed === false);
  if (setupFailed.length >= MIN_SESSIONS || (setupFailed.length > 0 && setupFailed.length * 2 >= measured.length && measured.length >= MIN_SESSIONS)) {
    const reasons = [
      ...new Set(
        setupFailed
          .flatMap((s) => [
            s.installed === false ? s.installed_evidence : null,
            s.configured_correctly === false ? s.configured_correctly_evidence : null,
            s.task_completed === false ? s.task_completed_evidence : null,
          ])
          .map((r) => r?.trim())
          .filter((r): r is string => !!r)
      ),
    ].slice(0, 6);
    add({
      id: "setup_failed:all",
      type: "setup_failed",
      title: `Fix the steps where ${brandName}'s setup fails`,
      action: `Agents choose to install ${brandName} and then fail to install, configure or finish the task. Fix the quick start and SDK docs at the step that fails${
        reasons.length > 0 ? ` (for example "${reasons[0]}")` : ""
      }: for each failure, add a short block with the literal error, the fix and the expected outcome, and add a runnable example that completes the task.`,
      why: `${setupFailed.length} of ${plural(measured.length, "measured session")} that chose to install ${brandName} didn't finish the setup.`,
      surface_tag: "yours",
      uplift_estimate: `${setupFailed.length} of ${total} sessions (${Math.round((setupFailed.length / total) * 100)}%) chose the install but didn't finish it`,
      inScope: new Set(measured.map((s) => s.session_id)),
      failed: setupFailed.map((s) => s.session_id),
      evidence: { urls: [], winners: [], reasons },
    });
  }

  // ---- rank and link to the existing fix list --------------------------------

  const fixUrls = input.fixes.map((f) => ({ fix: f, keys: new Set(f.urls.map(normalizeUrl)), sites: new Set(f.urls.map((u) => normalizeUrl(u).split("/")[0])) }));
  const coveredBy = (c: Omit<FixCandidate, "covered_by_fix">) => {
    const pages = c.evidence.urls.map((u) => normalizeUrl(u.url));
    const site = c.type === "third_party_gap" ? c.id.slice("third_party_gap:".length) : null;
    const hit = fixUrls.find(({ keys, sites }) => pages.some((p) => keys.has(p)) || (site !== null && sites.has(site)));
    return hit ? { rank: hit.fix.rank, title: hit.fix.title } : null;
  };

  const ranked = candidates
    .map((c) => ({ ...c, covered_by_fix: coveredBy(c) }))
    .sort((a, b) => b.impact * b.confidence.score - a.impact * a.confidence.score || b.evidence.n_failed - a.evidence.n_failed || a.id.localeCompare(b.id));

  return { generated_at: now.toISOString(), n_sessions: total, candidates: ranked };
}

/** A fix-list entry (data/fixes/<slug>.json) for a reviewed candidate. */
export function candidateToFix(candidate: FixCandidate, rank: number) {
  return {
    rank,
    title: candidate.title,
    surface_tag: candidate.surface_tag,
    action: candidate.action,
    why: candidate.why,
    model_urls: candidate.evidence.urls,
    uplift_estimate: candidate.uplift_estimate,
    generated_from: candidate.id,
  };
}
