/** The invite flow (J-07): an admin turns an access request from the website
 *  (J-04, J-05) into a client login and emails the requester a one-time link
 *  to set their own password. Pure functions only - the admin and auth routes
 *  add storage, Supabase Auth and email.
 *
 *  Client logins stay one per category (lib/auth/provisioning.ts): the
 *  username is the category slug, which the sign-in page resolves to the
 *  category's client ID. */

export type AccessRequestStatus = "new" | "approved" | "invited" | "declined";

export interface AccessRequestRow {
  id: number;
  full_name: string;
  email: string;
  company: string;
  website: string | null;
  note: string | null;
  status: AccessRequestStatus;
  category: string | null;
  emailed_at: string | null;
  invited_at: string | null;
  created_at: string;
}

/** Supabase's default lifetime for recovery links (Auth > Email OTP
 *  expiration). The invite email states it, so keep the two in step. */
export const SET_PASSWORD_LINK_HOURS = 1;

export const MIN_PASSWORD_LENGTH = 8;

/** Why a chosen password can't be used, or null when it can. */
export function passwordProblem(password: string, confirm: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (password.length > 200) return "Use at most 200 characters.";
  if (password !== confirm) return "The two passwords don't match.";
  return null;
}

/** The link in the invite email. token_hash comes from Supabase's
 *  generateLink and is redeemed once by /api/auth/set-password. */
export function setPasswordUrl(appUrl: string, tokenHash: string): string {
  return `${appUrl.replace(/\/+$/, "")}/set-password?${new URLSearchParams({ token_hash: tokenHash })}`;
}

/** The sign-in username for a category login: the slug, which the login
 *  route turns into `<slug>@agentsquared.com`. */
export function usernameFor(category: string): string {
  return category;
}

/** What an admin can do with a request in its current state. */
export function allowedActions(status: AccessRequestStatus): ("invite" | "resend" | "decline")[] {
  if (status === "invited") return ["resend"];
  if (status === "declined") return ["invite"];
  return ["invite", "decline"];
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** The email the requester gets. Their name and company came from a public
 *  form, so they are escaped. */
export function inviteEmail(input: { fullName: string; username: string; link: string; signInUrl: string }): {
  subject: string;
  html: string;
} {
  const firstName = input.fullName.trim().split(/\s+/)[0] || "there";
  const button =
    `<a href="${escapeHtml(input.link)}" style="display:inline-block;background:#5d5fef;color:#fff;` +
    `padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:600">Set your password</a>`;
  return {
    subject: "Your AgentSq access",
    html: [
      `<p>Hi ${escapeHtml(firstName)},</p>`,
      "<p>Your AgentSq workspace is ready. Here are the credentials you sign in with:</p>",
      `<p style="margin:16px 0">Username: <strong>${escapeHtml(input.username)}</strong><br>Password: the one you choose below</p>`,
      `<p>${button}</p>`,
      `<p style="color:#666">The link works once and expires in ${SET_PASSWORD_LINK_HOURS} hour${SET_PASSWORD_LINK_HOURS === 1 ? "" : "s"}. ` +
        "If it has expired, reply to this email and we'll send a new one.</p>",
      `<p>After that, sign in at <a href="${escapeHtml(input.signInUrl)}">${escapeHtml(input.signInUrl)}</a>.</p>`,
      "<p>The AgentSq team</p>",
    ].join("\n"),
  };
}
