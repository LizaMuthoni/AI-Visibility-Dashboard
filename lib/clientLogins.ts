/** Client login management (ADM-03): the state of each client's login and
 *  what an admin can do with it from the Clients page.
 *
 *  Each client has one shared login per category today (whether a client
 *  can have several is still Josh's call, ties to JA-11). The login is
 *  "invited" until someone signs in with it, which they do by setting their
 *  password from the invite link.
 *
 *  Pure functions only - app/api/admin/clients loads the logins, their last
 *  sign-in and the access request each was invited from. */

export type LoginState = "not_set_up" | "invited" | "never_used" | "active" | "suspended" | "canceled";

export type LoginAction = "resend_invite" | "cancel_invite" | "send_reset_link";

export interface LoginInput {
  provisioned: boolean;
  status: "active" | "suspended" | "canceled";
  lastSignInAt: string | null;
  /** The access request this login was invited from, if any. */
  invite: { email: string; invitedAt: string | null } | null;
}

export function loginState(l: LoginInput): LoginState {
  if (!l.provisioned) return "not_set_up";
  if (l.status !== "active") return l.status;
  if (l.lastSignInAt) return "active";
  return l.invite ? "invited" : "never_used";
}

/** What the Clients page offers for a login. A login someone has signed in
 *  with can't have its invite cancelled - deactivate it instead - and a
 *  suspended or cancelled login gets no links until it's active again. */
export function loginActions(l: LoginInput): LoginAction[] {
  const state = loginState(l);
  if (state === "invited") return ["resend_invite", "cancel_invite"];
  if (state === "never_used" || state === "active") return ["send_reset_link"];
  return [];
}

export const LOGIN_STATE_LABELS: Record<LoginState, string> = {
  not_set_up: "Not set up",
  invited: "Invited, waiting",
  never_used: "Never signed in",
  active: "Active",
  suspended: "Suspended",
  canceled: "Canceled",
};

/** The invite each category login came from: the latest invited access request for it. */
export function invitesByCategory<T extends { status: string; category: string | null; created_at: string }>(requests: T[]): Map<string, T> {
  const out = new Map<string, T>();
  for (const r of requests) {
    if (r.status !== "invited" || !r.category) continue;
    const seen = out.get(r.category);
    if (!seen || Date.parse(r.created_at) > Date.parse(seen.created_at)) out.set(r.category, r);
  }
  return out;
}
