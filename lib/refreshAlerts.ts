// Emails the team when Refresh data fails (D-02), through the help_email
// action so each alert is in the audit trail. At most one per client per
// ALERT_WINDOW_MINUTES, so repeated clicks on a broken refresh don't flood
// the inbox. Never throws: the caller is already handling a failure.
// startRefresh is the one way Refresh data and the Agents page start the
// GitHub workflow, so both treat a click during a running refresh the same.
import { supabase } from "./supabase";
import { ALERT_WINDOW_MINUTES, REFRESH_ALREADY_RUNNING, refreshFailureEmail, refreshStillRunning, refusedAsDuplicate, type RefreshFailure } from "./refreshFailure";
import type { ActionActor } from "./actionAudit";
import type { ActionRequestRow } from "./actionService";

export async function alertRefreshFailed(failure: RefreshFailure): Promise<{ sent: boolean; reason?: string }> {
  try {
    const since = new Date(Date.now() - ALERT_WINDOW_MINUTES * 60_000).toISOString();
    const { data: recent } = await supabase
      .from("action_requests")
      .select("id")
      .eq("category", failure.category)
      .eq("action_type", "help_email")
      .eq("payload_snapshot->>kind", "refresh_failed")
      .gte("requested_at", since)
      .limit(1);
    if ((recent ?? []).length > 0) return { sent: false, reason: `Already alerted in the last ${ALERT_WINDOW_MINUTES} minutes.` };

    const email = refreshFailureEmail(failure);
    const { requestAction } = await import("./actionService");
    const { request } = await requestAction({
      category: failure.category,
      actionType: "help_email",
      payload: { subject: email.subject, html: email.html, kind: "refresh_failed", stage: failure.stage, reason: failure.reason },
      actor: { id: null, role: "system", category: failure.category, label: "refresh alert" },
    });
    return request.state === "succeeded" ? { sent: true } : { sent: false, reason: `The alert action ended ${request.state}.` };
  } catch (err) {
    return { sent: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

/** True while this category's last started refresh is still running (see
 *  refreshStillRunning). On a read error it says no, so a click still starts one. */
export async function refreshRunning(category: string, now = new Date()): Promise<boolean> {
  const [started, data, failed] = await Promise.all([
    supabase.from("action_requests").select("requested_at").eq("category", category).eq("action_type", "refresh_dispatch").eq("state", "succeeded").order("requested_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("metrics_cache").select("computed_at").eq("category", category).eq("key", "overview").maybeSingle(),
    supabase.from("action_requests").select("requested_at").eq("category", category).eq("action_type", "help_email").eq("payload_snapshot->>kind", "refresh_failed").order("requested_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (started.error || data.error || failed.error) return false;
  return refreshStillRunning({
    startedAt: (started.data?.requested_at as string | undefined) ?? null,
    dataAt: (data.data?.computed_at as string | undefined) ?? null,
    failedAt: (failed.data?.requested_at as string | undefined) ?? null,
    now,
  });
}

export type RefreshStart =
  | { ok: true; alreadyRunning: false; request: ActionRequestRow }
  | { ok: true; alreadyRunning: true; message: string }
  | { ok: false; error: string };

/** Starts the GitHub refresh workflow for Refresh data and the Agents page
 *  Search. A click while one is running waits for it: no second run, no
 *  failure alert (D-02). A real failure emails the team; the client gets a
 *  plain message. */
export async function startRefresh(category: string, actor: ActionActor): Promise<RefreshStart> {
  if (await refreshRunning(category)) return { ok: true, alreadyRunning: true, message: REFRESH_ALREADY_RUNNING };
  const { requestAction } = await import("./actionService");
  const { refreshFailedMessage } = await import("./githubDispatch");
  let result: Awaited<ReturnType<typeof requestAction>>;
  try {
    result = await requestAction({ category, actionType: "refresh_dispatch", payload: {}, actor });
  } catch (err) {
    // e.g. a database without the latest db/supabase-migration.sql, whose
    // index still refuses a second refresh.
    const reason = err instanceof Error ? err.message : String(err);
    console.error(`Refresh dispatch failed for ${category}: ${reason}`);
    await alertRefreshFailed({ category, stage: "start", reason, who: actor.label || actor.id });
    return { ok: false, error: refreshFailedMessage(reason, actor.role) };
  }
  if (result.request.state === "succeeded") return { ok: true, alreadyRunning: false, request: result.request };
  if (refusedAsDuplicate(result.request.pre_checks)) return { ok: true, alreadyRunning: true, message: REFRESH_ALREADY_RUNNING };
  const rawError = String(result.request.execution_result?.error ?? "Refresh dispatch failed");
  console.error(`Refresh dispatch failed for ${category}: ${rawError}`);
  await alertRefreshFailed({ category, stage: "start", reason: rawError, who: actor.label || actor.id });
  return { ok: false, error: refreshFailedMessage(rawError, actor.role) };
}
