// Monitoring -> Health (IMP-11): one row per client showing that data is
// flowing - last successful Refresh data, last test run, failed runs since
// the last good refresh, pending approvals and open activation requests -
// with clients that have no successful refresh in staleDays flagged.
// Pure, so the Health tab can import it - lib/clientHealthServer.ts loads.

import { refusedAsDuplicate } from "./refreshFailure";

/** Activation request statuses that are finished (shared with the admin Overview). */
export const ACTIVATION_DONE = new Set(["done", "resolved", "delivered", "closed", "declined"]);

export const DEFAULT_STALE_DAYS = 7;
export const STALE_DAY_CHOICES = [3, 7, 14, 30] as const;
/** A test run with no finish time this long after it started didn't finish. */
export const UNFINISHED_RUN_HOURS = 6;

export interface HealthCategory {
  slug: string;
  brand: string;
  is_demo: boolean;
}
export interface HealthRefresh {
  category: string;
  computed_at: string;
}
export interface HealthRun {
  run_id: string;
  category: string;
  started_at: string;
  finished_at: string | null;
}
/** A failed refresh_dispatch, or a refresh_failed alert for a failure while running. */
export interface HealthFailedAction {
  category: string;
  action_type: string;
  requested_at: string;
  execution_result: { error?: unknown } | null;
  payload_snapshot: { kind?: unknown; stage?: unknown; reason?: unknown; html?: unknown } | null;
  /** A refresh_dispatch's checks: one refused only as a duplicate isn't a failure. */
  pre_checks?: { name: string; status: string }[] | null;
}
export interface HealthCount {
  category: string;
  status?: string;
}

export interface HealthFailure {
  at: string;
  what: "Refresh couldn't start" | "Refresh failed while running" | "Test run didn't finish";
  error: string;
}

export interface HealthRow {
  category: string;
  brand: string;
  isDemo: boolean;
  lastRefreshAt: string | null;
  lastRunAt: string | null;
  /** Failures since the last successful refresh, newest first. */
  failures: HealthFailure[];
  pendingApprovals: number;
  openActivations: number;
  /** No successful refresh in staleDays (or ever). */
  stale: boolean;
}

/** The reason a refresh_failed alert carries; older alerts only have it in their email. */
function alertReason(p: HealthFailedAction["payload_snapshot"]): string {
  if (typeof p?.reason === "string" && p.reason) return p.reason;
  const html = typeof p?.html === "string" ? p.html : "";
  const line = html.match(/<p>Reason: ([^<]*)<\/p>/)?.[1];
  return line ? line.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'") : "No reason recorded.";
}

export function buildHealthRows(input: {
  categories: HealthCategory[];
  refreshes: HealthRefresh[];
  runs: HealthRun[];
  failedActions: HealthFailedAction[];
  approvals: HealthCount[];
  activations: HealthCount[];
  now: Date;
  staleDays: number;
}): HealthRow[] {
  const latest = (map: Map<string, string>, category: string, at: string) => {
    const prev = map.get(category);
    if (!prev || Date.parse(at) > Date.parse(prev)) map.set(category, at);
  };
  const lastRefresh = new Map<string, string>();
  for (const r of input.refreshes) latest(lastRefresh, r.category, r.computed_at);
  const lastRun = new Map<string, string>();
  for (const r of input.runs) latest(lastRun, r.category, r.started_at);

  const failures = new Map<string, HealthFailure[]>();
  const add = (category: string, f: HealthFailure) => {
    const since = lastRefresh.get(category);
    if (since && Date.parse(f.at) <= Date.parse(since)) return; // a later refresh worked
    failures.set(category, [...(failures.get(category) ?? []), f]);
  };
  for (const a of input.failedActions) {
    if (a.action_type === "refresh_dispatch") {
      if (refusedAsDuplicate(a.pre_checks)) continue; // a second click while one ran (D-02)
      const error = a.execution_result?.error;
      add(a.category, { at: a.requested_at, what: "Refresh couldn't start", error: error ? String(error) : "No reason recorded." });
    } else if (a.payload_snapshot?.kind === "refresh_failed" && a.payload_snapshot.stage === "run") {
      // A failure at the start is already the failed refresh_dispatch above.
      add(a.category, { at: a.requested_at, what: "Refresh failed while running", error: alertReason(a.payload_snapshot) });
    }
  }
  const unfinishedBefore = input.now.getTime() - UNFINISHED_RUN_HOURS * 3_600_000;
  for (const r of input.runs) {
    if (r.finished_at || Date.parse(r.started_at) > unfinishedBefore) continue;
    add(r.category, { at: r.started_at, what: "Test run didn't finish", error: `Run ${r.run_id} has no finish time.` });
  }

  const count = (rows: HealthCount[], keep: (r: HealthCount) => boolean) => {
    const m = new Map<string, number>();
    for (const r of rows) if (keep(r)) m.set(r.category, (m.get(r.category) ?? 0) + 1);
    return m;
  };
  const approvals = count(input.approvals, () => true);
  const activations = count(input.activations, (r) => !ACTIVATION_DONE.has(r.status ?? ""));

  const staleBefore = input.now.getTime() - input.staleDays * 86_400_000;
  return input.categories
    .map((c) => {
      const lastRefreshAt = lastRefresh.get(c.slug) ?? null;
      return {
        category: c.slug,
        brand: c.brand,
        isDemo: c.is_demo,
        lastRefreshAt,
        lastRunAt: lastRun.get(c.slug) ?? null,
        failures: (failures.get(c.slug) ?? []).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)),
        pendingApprovals: approvals.get(c.slug) ?? 0,
        openActivations: activations.get(c.slug) ?? 0,
        stale: !lastRefreshAt || Date.parse(lastRefreshAt) < staleBefore,
      };
    })
    .sort(
      (a, b) =>
        Number(b.failures.length > 0) - Number(a.failures.length > 0) ||
        Number(b.stale) - Number(a.stale) ||
        a.brand.localeCompare(b.brand)
    );
}
