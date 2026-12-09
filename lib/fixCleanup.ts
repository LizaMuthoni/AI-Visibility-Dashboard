// IMP-02: what a person may withdraw or delete on a fix. Rules live here so the API and the
// screens agree. Nothing that records a decision (an approved draft, an attempt that returned a
// draft or was implemented) can be deleted: those stay as the audit trail.

export type RouteAttemptStatus = "started" | "handoff_sent" | "draft_returned" | "implemented" | "superseded" | "abandoned";

/** A draft that nobody has approved or applied can be deleted. */
export function draftCanBeDeleted(draft: { approved_at: string | null; applied_at: string | null }): boolean {
  return !draft.approved_at && !draft.applied_at;
}

/**
 * "withdraw": the route is still in flight, so it is marked abandoned and stays in the history.
 * "delete": it is already over (switched away or abandoned), so the row can be removed.
 * null: it produced something, keep it.
 */
export function attemptCleanupAction(status: RouteAttemptStatus): "withdraw" | "delete" | null {
  if (status === "started" || status === "handoff_sent") return "withdraw";
  if (status === "superseded" || status === "abandoned") return "delete";
  return null;
}
