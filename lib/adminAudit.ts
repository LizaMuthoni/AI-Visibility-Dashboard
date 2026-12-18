/** Admin audit log (ADM-12): who changed what across clients, when, and the
 *  before and after. Recorded by the admin routes through
 *  lib/adminAuditLog.ts into admin_audit_events, which is append-only.
 *
 *  Pure functions only. */

export const ADMIN_ACTIONS = {
  "sales.approved": "Recorded client approval for a sales quote",
  "sales.revoked": "Revoked client approval for a sales quote",
  "client_login.created": "Created a client login",
  "client_login.password_reset": "Reset a client password",
  "client_login.agents_changed": "Changed agent access",
  "client_login.status_changed": "Changed a login's status",
  "client_login.removed": "Removed a client login",
  "client_login.invite_resent": "Resent an invite",
  "client_login.invite_cancelled": "Cancelled an invite",
  "client_login.reset_link_sent": "Sent a reset link",
  "client_login.features_changed": "Switched features",
  "access_request.accepted": "Accepted an access request",
  "access_request.invited": "Sent access from an access request",
  "access_request.resent": "Resent an access-request invite",
  "access_request.declined": "Declined an access request",
  "access_request.noted": "Noted an access request",
  "team_member.added": "Added a team member",
  "team_member.changed": "Changed a team member",
  "team_member.login_created": "Created a team login",
  "team_member.password_reset": "Reset a team password",
  "team_member.role_changed": "Changed a team role",
  "team_member.removed": "Removed a team member",
  "approval_policy.changed": "Changed an approval policy",
  "data_quality.dismissed": "Dismissed a data quality issue",
} as const;

export type AdminAction = keyof typeof ADMIN_ACTIONS;

export interface AdminAuditEvent {
  id: number;
  actor_id: string | null;
  actor_email: string | null;
  action: AdminAction | string;
  target_type: string;
  target: string;
  category: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  note: string | null;
  occurred_at: string;
}

/** Keys never written to the log, however they're passed in. */
const SECRET_KEYS = /password|token|secret|api_?key/i;

/** Drops secrets from a before/after snapshot. */
export function redact(value: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!value) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) if (!SECRET_KEYS.test(k)) out[k] = v;
  return Object.keys(out).length > 0 ? out : null;
}

function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "none";
  if (Array.isArray(v)) return v.length === 0 ? "none" : v.join(", ");
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/** "status: active → suspended", one per field that differs. */
export function describeChange(before: Record<string, unknown> | null, after: Record<string, unknown> | null): string[] {
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])];
  return keys
    .filter((k) => JSON.stringify(before?.[k] ?? null) !== JSON.stringify(after?.[k] ?? null))
    .map((k) => (before && k in before ? `${k}: ${show(before[k])} → ${show(after?.[k])}` : `${k}: ${show(after?.[k])}`));
}

export interface AuditFilters {
  actor?: string;
  category?: string;
  /** An action, or a prefix like "team_member". */
  type?: string;
}

export function matchesFilters(e: AdminAuditEvent, f: AuditFilters): boolean {
  if (f.actor && e.actor_email !== f.actor) return false;
  if (f.category && e.category !== f.category) return false;
  if (f.type && e.action !== f.type && !e.action.startsWith(`${f.type}.`)) return false;
  return true;
}

export const ACTION_GROUPS: { id: string; label: string }[] = [
  { id: "client_login", label: "Client logins" },
  { id: "access_request", label: "Access requests" },
  { id: "team_member", label: "Team" },
  { id: "approval_policy", label: "Approval policies" },
  { id: "data_quality", label: "Data quality" },
];
