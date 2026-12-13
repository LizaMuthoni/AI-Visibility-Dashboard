/** Data quality alerts (ADM-10): catch bad data before it reaches a client
 *  report. Four kinds of issue, each kept in data_quality_issues under a
 *  stable key so it shows once until it's fixed:
 *  - a session file ingest rejected (the file and why),
 *  - a retest that compared the data with itself (IMP-06's rule, e.g. T-05),
 *  - a client's brand mentions or installs dropping to zero between two
 *    snapshots,
 *  - a recorded run with no sessions.
 *
 *  Pure functions only - lib/dataQualityChecks.ts loads the rows, records the
 *  issues and sends the daily summary; scripts/ingest.ts reports rejections. */

import { checkRetest, type RetestCheckInput } from "./retestSafeguards";

export type IssueKind = "ingest_rejected" | "odd_retest" | "drop_to_zero" | "empty_run";

export interface DataIssue {
  category: string;
  kind: IssueKind;
  /** Stable per category and kind, e.g. the file name or run id. */
  ref: string;
  /** The file or record it's about, as shown to the team. */
  subject: string;
  reason: string;
}

export const KIND_LABELS: Record<IssueKind, string> = {
  ingest_rejected: "Session file rejected",
  odd_retest: "Retest isn't a result",
  drop_to_zero: "Dropped to zero",
  empty_run: "Run with no sessions",
};

/** Ingest's rejected files, one issue each. */
export function ingestIssues(category: string, rejected: { file: string; errors: string[] }[]): DataIssue[] {
  return rejected.map((r) => ({
    category,
    kind: "ingest_rejected",
    ref: r.file,
    subject: `data/sessions/${category}/${r.file}`,
    reason: r.errors.join(" "),
  }));
}

export interface RetestRow extends RetestCheckInput {
  id: number;
  category: string;
  fix_title: string;
}

/** Stored retests whose result compares the data with itself. */
export function oddRetests(rows: RetestRow[]): DataIssue[] {
  return rows.flatMap((r) => {
    const check = checkRetest(r);
    return check.reportable
      ? []
      : [{ category: r.category, kind: "odd_retest" as const, ref: `retest:${r.id}`, subject: `Retest #${r.id} of "${r.fix_title}"`, reason: check.problems.join(" ") }];
  });
}

export interface SnapshotRow {
  category: string;
  computed_at: string;
  n_sessions: number;
  brand_first_pct: number;
  brand_seen_pct: number;
}

/** A client whose latest snapshot shows mentions or installs at zero after a non-zero one. */
export function dropsToZero(snapshots: SnapshotRow[]): DataIssue[] {
  const byCategory = new Map<string, SnapshotRow[]>();
  for (const s of snapshots) byCategory.set(s.category, [...(byCategory.get(s.category) ?? []), s]);
  const out: DataIssue[] = [];
  for (const [category, rows] of byCategory) {
    const [latest, previous] = [...rows].sort((a, b) => Date.parse(b.computed_at) - Date.parse(a.computed_at));
    if (!latest || !previous) continue;
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    const dropped: string[] = [];
    if (latest.brand_seen_pct === 0 && previous.brand_seen_pct > 0) dropped.push(`mentions fell from ${pct(previous.brand_seen_pct)} to 0%`);
    if (latest.brand_first_pct === 0 && previous.brand_first_pct > 0) dropped.push(`installs fell from ${pct(previous.brand_first_pct)} to 0%`);
    if (latest.n_sessions === 0 && previous.n_sessions > 0) dropped.push(`sessions fell from ${previous.n_sessions} to 0`);
    if (dropped.length === 0) continue;
    out.push({
      category,
      kind: "drop_to_zero",
      ref: `snapshot:${latest.computed_at}`,
      subject: `Snapshot of ${latest.computed_at.slice(0, 16).replace("T", " ")}`,
      reason: `Between the last two snapshots, ${dropped.join(", ")}. Check the latest run before it reaches a report.`,
    });
  }
  return out;
}

/** A run this young may still be running or waiting to be ingested. */
export const EMPTY_RUN_GRACE_HOURS = 6;

/** Recorded runs that brought in no sessions (legacy hand-run batches and runs still in progress aside).
 *  A refresh doesn't keep earlier refreshes' sessions: each one replaces a
 *  client's sessions with the committed ones plus its own. So a run whose
 *  sessions are gone because a later run of the same runner and agent
 *  brought in new ones was replaced, not empty, and isn't flagged. */
export function emptyRuns(
  runs: { run_id: string; category: string; started_at: string; is_legacy: boolean; runner?: string | null; agent?: string | null }[],
  sessionCounts: Map<string, number>,
  now: Date = new Date()
): DataIssue[] {
  const cutoff = now.getTime() - EMPTY_RUN_GRACE_HOURS * 3_600_000;
  const sameKind = (r: (typeof runs)[number]) => `${r.category}|${r.runner ?? ""}|${r.agent ?? ""}`;
  const latestWithSessions = new Map<string, number>();
  for (const r of runs) {
    if ((sessionCounts.get(r.run_id) ?? 0) === 0) continue;
    const at = Date.parse(r.started_at);
    if (at > (latestWithSessions.get(sameKind(r)) ?? -Infinity)) latestWithSessions.set(sameKind(r), at);
  }
  const replaced = (r: (typeof runs)[number]) => (latestWithSessions.get(sameKind(r)) ?? -Infinity) > Date.parse(r.started_at);
  return runs
    .filter((r) => !r.is_legacy && (sessionCounts.get(r.run_id) ?? 0) === 0 && Date.parse(r.started_at) < cutoff && !replaced(r))
    .map((r) => ({
      category: r.category,
      kind: "empty_run" as const,
      ref: `run:${r.run_id}`,
      subject: `Run ${r.run_id.slice(0, 8)} (started ${r.started_at.slice(0, 10)})`,
      reason: "The run is recorded but no sessions from it were ingested. It may have failed part-way, or its session files weren't ingested.",
    }));
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** The daily team summary: what's new since yesterday first, then the count still open. */
const SUMMARY_LIMIT = 20;

export function summaryEmail(fresh: DataIssue[], openCount: number, monitoringUrl: string): { subject: string; html: string } {
  const more = fresh.length - SUMMARY_LIMIT;
  const items = fresh
    .slice(0, SUMMARY_LIMIT)
    .map((i) => `<li><strong>${escapeHtml(i.category)}</strong>, ${escapeHtml(KIND_LABELS[i.kind])}: ${escapeHtml(i.subject)}. ${escapeHtml(i.reason)}</li>`)
    .join("");
  return {
    subject: `AgentSq data quality: ${fresh.length} new issue${fresh.length === 1 ? "" : "s"}`,
    html: [
      `<p>${fresh.length} new data quality issue${fresh.length === 1 ? "" : "s"} since the last check (${openCount} open in all):</p>`,
      `<ul>${items}</ul>`,
      more > 0 ? `<p>And ${more} more.</p>` : "",
      `<p><a href="${escapeHtml(monitoringUrl)}">Open Monitoring, Data quality</a></p>`,
    ].join("\n"),
  };
}
