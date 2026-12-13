// Data quality checks (ADM-10): records issues found by lib/dataQuality.ts in
// data_quality_issues, marks them resolved once they're no longer found, and
// emails the team when new ones appear. scripts/ingest.ts reports rejected
// session files; the daily run (or Monitoring's "Check now") finds the rest.
import { supabase, fetchAllRows } from "./supabase";
import { getEnv } from "./env";
import { dropsToZero, emptyRuns, ingestIssues, oddRetests, summaryEmail, type DataIssue, type IssueKind, type RetestRow, type SnapshotRow } from "./dataQuality";

export interface StoredIssue extends DataIssue {
  id: number;
  first_seen_at: string;
  last_seen_at: string;
  resolved_at: string | null;
  dismissed_at: string | null;
  dismissed_by: string | null;
}

const key = (i: { category: string; kind: string; ref: string }) => `${i.category}|${i.kind}|${i.ref}`;

function migrationError(message: string): Error {
  return new Error(/data_quality_issues/.test(message) ? "Data quality alerts need the latest database migration to be applied." : message);
}

/** Saves what a check found, within its scope (these kinds, optionally one
 *  category): new issues are added, ones found again are refreshed (and
 *  reopened if they had cleared), and ones no longer found are resolved.
 *  Returns the issues that are new or came back. */
export async function recordIssues(found: DataIssue[], scope: { kinds: IssueKind[]; category?: string }): Promise<DataIssue[]> {
  let query = supabase.from("data_quality_issues").select("id, category, kind, ref, resolved_at").in("kind", scope.kinds);
  if (scope.category) query = query.eq("category", scope.category);
  const { data, error } = await query;
  if (error) throw migrationError(error.message);

  const now = new Date().toISOString();
  const existing = new Map((data ?? []).map((r) => [key(r), r as { id: number; resolved_at: string | null }]));
  const foundKeys = new Set(found.map(key));

  const fresh = found.filter((i) => !existing.has(key(i)) || existing.get(key(i))!.resolved_at !== null);
  const inserts = found.filter((i) => !existing.has(key(i)));
  if (inserts.length > 0) {
    const { error: insertError } = await supabase.from("data_quality_issues").insert(inserts.map((i) => ({ ...i, first_seen_at: now, last_seen_at: now })));
    if (insertError) throw migrationError(insertError.message);
  }
  for (const i of found) {
    const row = existing.get(key(i));
    if (row) await supabase.from("data_quality_issues").update({ subject: i.subject, reason: i.reason, last_seen_at: now, resolved_at: null }).eq("id", row.id);
  }
  const cleared = [...existing.entries()].filter(([k, r]) => !foundKeys.has(k) && r.resolved_at === null).map(([, r]) => r.id);
  if (cleared.length > 0) await supabase.from("data_quality_issues").update({ resolved_at: now }).in("id", cleared);
  return fresh;
}

/** Called by scripts/ingest.ts after each category: its rejected files now. */
export async function recordIngestIssues(category: string, rejected: { file: string; errors: string[] }[]): Promise<DataIssue[]> {
  return recordIssues(ingestIssues(category, rejected), { kinds: ["ingest_rejected"], category });
}

async function sendSummary(fresh: DataIssue[]): Promise<boolean> {
  const { count } = await supabase
    .from("data_quality_issues")
    .select("id", { count: "exact", head: true })
    .is("resolved_at", null)
    .is("dismissed_at", null);
  const appUrl = (getEnv("APP_URL") || "https://app.agentsq.co").replace(/\/+$/, "");
  const email = summaryEmail(fresh, count ?? fresh.length, `${appUrl}/admin/monitoring?tab=data-quality`);
  const { sendEmail, TEAM_ESCALATION_EMAILS } = await import("./email");
  return (await sendEmail({ to: TEAM_ESCALATION_EMAILS, subject: email.subject, html: email.html })).ok;
}

/** The daily run: finds odd retests, drops to zero and empty runs, records them,
 *  and emails the team about any that are new (rejected files included). */
export async function runDataQualityChecks(): Promise<{ found: number; fresh: DataIssue[]; emailed: boolean }> {
  const [retests, snapshots, runs, sessionRuns] = await Promise.all([
    fetchAllRows<RetestRow>((from, to) =>
      supabase
        .from("fix_retests")
        .select("id, category, fix_title, change_live_at, baseline_computed_at, retest_computed_at, baseline_run_id, retest_run_id")
        .neq("result", "pending")
        .range(from, to)
    ),
    fetchAllRows<SnapshotRow>((from, to) =>
      supabase.from("metrics_snapshots").select("category, computed_at, n_sessions, brand_first_pct, brand_seen_pct").order("computed_at", { ascending: false }).range(from, to)
    ),
    fetchAllRows<{ run_id: string; category: string; started_at: string; is_legacy: boolean; runner: string; config_json: string | null }>((from, to) =>
      supabase.from("runs").select("run_id, category, started_at, is_legacy, runner, config_json").range(from, to)
    ),
    fetchAllRows<{ run_id: string | null }>((from, to) => supabase.from("sessions").select("run_id").not("run_id", "is", null).range(from, to)),
  ]);

  const counts = new Map<string, number>();
  for (const s of sessionRuns) if (s.run_id) counts.set(s.run_id, (counts.get(s.run_id) ?? 0) + 1);
  const agentOf = (json: string | null): string | null => {
    try {
      return (JSON.parse(json ?? "{}") as { agent?: string }).agent ?? null;
    } catch {
      return null;
    }
  };
  const runsWithAgent = runs.map(({ config_json, ...r }) => ({ ...r, agent: agentOf(config_json) }));
  const found = [...oddRetests(retests), ...dropsToZero(snapshots), ...emptyRuns(runsWithAgent, counts)];
  const fresh = await recordIssues(found, { kinds: ["odd_retest", "drop_to_zero", "empty_run"] });

  // Rejected files found by ingest since the last summary count as new too.
  const { data: lastRun } = await supabase
    .from("job_runs")
    .select("ran_at")
    .eq("job_name", "data-quality")
    .eq("status", "success")
    .order("ran_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  let ingestQuery = supabase
    .from("data_quality_issues")
    .select("category, kind, ref, subject, reason")
    .eq("kind", "ingest_rejected")
    .is("resolved_at", null)
    .is("dismissed_at", null);
  if (lastRun?.ran_at) ingestQuery = ingestQuery.gt("first_seen_at", lastRun.ran_at);
  const { data: newRejections } = await ingestQuery;
  const allFresh = [...fresh, ...((newRejections ?? []) as DataIssue[])];

  let emailed = false;
  if (allFresh.length > 0) {
    try {
      emailed = await sendSummary(allFresh);
    } catch {
      // The issues are saved and show on Monitoring either way.
    }
  }
  return { found: found.length, fresh: allFresh, emailed };
}

export async function listDataQualityIssues(opts: { includeClosed?: boolean } = {}): Promise<StoredIssue[]> {
  let query = supabase.from("data_quality_issues").select("*").order("first_seen_at", { ascending: false }).limit(500);
  if (!opts.includeClosed) query = query.is("resolved_at", null).is("dismissed_at", null);
  const { data, error } = await query;
  if (error) throw migrationError(error.message);
  return (data ?? []) as StoredIssue[];
}

/** The team decided an issue isn't a problem; it stays dismissed even if found again. */
export async function dismissDataQualityIssue(id: number, by: string): Promise<void> {
  const { error } = await supabase.from("data_quality_issues").update({ dismissed_at: new Date().toISOString(), dismissed_by: by }).eq("id", id);
  if (error) throw migrationError(error.message);
}
