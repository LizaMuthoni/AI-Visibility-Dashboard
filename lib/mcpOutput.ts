import { considered } from "./outcomes";

// What the MCP tools return to a client's own Claude or ChatGPT, in the app's
// outcome words (CM-12): Installed, Considered (mentioned but not installed)
// and Not considered, which add up to 100. Kept apart from mcpTools.ts so it
// can be tested without the database.

const pct = (share: number) => Math.round(share * 100);

export function visibilityOverviewOutput(
  brand: string | undefined,
  overview: { brand_first_pct: number; brand_seen_pct: number; n_sessions: number; n_questions: number; n_sites_read: number }
) {
  return {
    brand,
    brand_installed_pct: pct(overview.brand_first_pct),
    brand_considered_pct: pct(considered(overview.brand_seen_pct, overview.brand_first_pct)),
    brand_not_considered_pct: pct(Math.max(0, 1 - overview.brand_seen_pct)),
    sessions: overview.n_sessions,
    developer_prompts: overview.n_questions,
    distinct_sites_read: overview.n_sites_read,
  };
}

export function competitorOutput(v: { name: string; first_pct: number; seen_pct: number }) {
  return { name: v.name, installed_pct: pct(v.first_pct), considered_pct: pct(considered(v.seen_pct, v.first_pct)) };
}
