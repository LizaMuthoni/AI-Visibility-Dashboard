// Duplicate protection for outbound actions: a second click (or a retried
// request) must not send another email or create another GitHub issue.
import { supabase } from "./supabase";
import { makeFixReference } from "./fixReference";

const HELP_DUPLICATE_WINDOW_MS = 15 * 60_000;

/** A GitHub issue request for this fix that is waiting for approval or running. */
export async function findOpenIssueRequest(category: string, fixTitle: string): Promise<Record<string, unknown> | null> {
  const fixRef = makeFixReference(category, fixTitle);
  if (!fixRef) return null;
  const { data, error } = await supabase
    .from("action_requests")
    .select("*")
    .eq("category", category)
    .eq("fix_ref", fixRef)
    .eq("action_type", "github_issue")
    .in("state", ["requested", "approved", "executing"])
    .order("requested_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return error ? null : ((data as Record<string, unknown> | null) ?? null);
}

/** An identical "call in the cavalry" request for this fix that is still
 *  pending, or succeeded within the last 15 minutes. A deliberate re-request
 *  later, or with a different message, is not a duplicate. */
export async function findRecentHelpRequest(input: {
  category: string;
  fixTitle: string;
  message: string;
  urgency: string;
  requesterEmail?: string;
}): Promise<{ actionId: string; activationRequestId: number | null } | null> {
  const fixRef = makeFixReference(input.category, input.fixTitle);
  if (!fixRef) return null;
  const since = new Date(Date.now() - HELP_DUPLICATE_WINDOW_MS).toISOString();
  const { data, error } = await supabase
    .from("action_requests")
    .select("id, payload_snapshot, execution_result")
    .eq("category", input.category)
    .eq("fix_ref", fixRef)
    .eq("action_type", "help_email")
    .gte("requested_at", since)
    .in("state", ["requested", "approved", "executing", "succeeded"]);
  if (error) return null;
  const match = (data ?? []).find((row) => {
    const p = (row.payload_snapshot ?? {}) as Record<string, unknown>;
    return (
      p.message === input.message &&
      p.urgency === input.urgency &&
      (p.requester_email ?? "") === (input.requesterEmail ?? "")
    );
  });
  if (!match) return null;
  const result = (match.execution_result ?? {}) as { activation_request_id?: number | null };
  return { actionId: match.id as string, activationRequestId: result.activation_request_id ?? null };
}
