import { considered } from "./outcomes";
import type { MeasuredInstalls } from "./measuredInstalls";

// What the MCP tools return to a client's own Claude or ChatGPT, in the app's
// outcome words (CM-12): Installed, Considered (mentioned but not installed)
// and Not considered, which add up to 100. Kept apart from mcpTools.ts so it
// can be tested without the database.

const pct = (share: number) => Math.round(share * 100);

// SC-15: the client's own Claude is the main place AgentSq is read, so it gets
// the same rules as the web app's Overview (Josh's 16 Dec notes).
export const MCP_INSTRUCTIONS = [
  "AgentSq shows the decisions coding agents make on their own when developers ask them to build something.",
  "When you present AgentSq data:",
  "- Lead with what the brand is losing: open with the headline from get_visibility_overview (\"<Brand> was not installed in X% of builds tested.\").",
  "- Say \"builds\" for the tests, never \"answers\". Say \"scenarios\", not \"use cases\".",
  "- Keep it short: the headline and at most five points of under 10 words each.",
  "- Give a fix's full steps only when the user asks to fix it (get_fix_detail or get_fix_handoff), not in the first summary.",
].join("\n");

/** SC-02, SC-03: the same headline and three bullets as the Overview. */
export function overviewHeadline(
  brand: string | undefined,
  overview: { brand_first_pct: number; brand_seen_pct: number; n_sessions: number },
  topRival?: { name: string; first_pct: number } | null
) {
  const name = brand ?? "The brand";
  const lost = pct(Math.max(0, 1 - overview.brand_first_pct));
  return {
    headline: `${name} was not installed in ${lost}% of builds tested.`,
    summary: [
      `Considered, not installed: ${pct(considered(overview.brand_seen_pct, overview.brand_first_pct))}%`,
      `Not considered at all: ${pct(Math.max(0, 1 - overview.brand_seen_pct))}%`,
      ...(topRival ? [`${topRival.name} installed most often: ${pct(topRival.first_pct)}%`] : []),
    ],
  };
}

export function visibilityOverviewOutput(
  brand: string | undefined,
  overview: { brand_first_pct: number; brand_seen_pct: number; n_sessions: number; n_questions: number; n_sites_read: number; measured_installs?: MeasuredInstalls },
  topRival?: { name: string; first_pct: number } | null
) {
  return {
    brand,
    ...overviewHeadline(brand, overview, topRival),
    brand_installed_pct: pct(overview.brand_first_pct),
    brand_considered_pct: pct(considered(overview.brand_seen_pct, overview.brand_first_pct)),
    brand_not_considered_pct: pct(Math.max(0, 1 - overview.brand_seen_pct)),
    builds_tested: overview.n_sessions,
    developer_prompts: overview.n_questions,
    distinct_sites_read: overview.n_sites_read,
    real_builds: realBuildsOutput(overview.measured_installs),
  };
}

/** J-10: what sandbox builds actually installed; null until a build has run. */
export function realBuildsOutput(m: MeasuredInstalls | undefined) {
  if (!m || m.n_builds === 0) return null;
  const ofInstalls = (n: number) => (m.brand_installed > 0 ? pct(n / m.brand_installed) : null);
  return {
    builds: m.n_builds,
    brand_installed_pct: pct(m.brand_installed_pct),
    brand_configured_correctly_pct: ofInstalls(m.brand_configured),
    brand_considered_not_installed_pct: m.brand_considered === undefined ? null : pct(m.brand_considered / m.n_builds),
    brand_task_completed_pct: m.n_task_measured > 0 ? ofInstalls(m.brand_task_completed) : null,
    installed_instead: m.installed_by_vendor.filter((v) => !v.is_brand).map((v) => ({ name: v.name, builds: v.n })),
  };
}

export function competitorOutput(v: { name: string; first_pct: number; seen_pct: number }) {
  return { name: v.name, installed_pct: pct(v.first_pct), considered_pct: pct(considered(v.seen_pct, v.first_pct)) };
}

/** J-10: the real-build numbers as one sentence for a text summary. */
export function realBuildsLine(m: MeasuredInstalls | undefined): string {
  const r = realBuildsOutput(m);
  // SC-06: say nothing until a sandbox build has run, as on the Overview.
  if (!r) return "";
  return ` Real builds (${r.builds}, measured from the project's files): brand installed ${r.brand_installed_pct}%${r.brand_considered_not_installed_pct ? `, considered but not installed ${r.brand_considered_not_installed_pct}%` : ""}${r.brand_configured_correctly_pct !== null ? `, configured correctly in ${r.brand_configured_correctly_pct}% of installs` : ""}${r.installed_instead.length > 0 ? `; installed instead: ${r.installed_instead.map((v) => `${v.name} (${v.builds})`).join(", ")}` : ""}.`;
}
