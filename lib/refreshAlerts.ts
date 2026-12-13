// Emails the team when Refresh data fails (D-02), through the help_email
// action so each alert is in the audit trail. At most one per client per
// ALERT_WINDOW_MINUTES, so repeated clicks on a broken refresh don't flood
// the inbox. Never throws: the caller is already handling a failure.
import { supabase } from "./supabase";
import { ALERT_WINDOW_MINUTES, refreshFailureEmail, type RefreshFailure } from "./refreshFailure";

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
