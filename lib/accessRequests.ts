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
  /** The team's own note; absent until the team_note migration is applied. */
  team_note?: string | null;
}

// ---- the inbox (ADM-04) ------------------------------------------------------

/** Website and app say "we reply within 3 working days" (TL-10). */
export const REPLY_WITHIN_DAYS = 3;

/** The website's and app's "Get a sample report" choice starts the note with this. */
export const SAMPLE_REPORT_MARK = "Sample report requested.";

export const MAX_TEAM_NOTE_LENGTH = 2000;

export type RequestFilter = "new" | "invited" | "declined" | "all";

export const REQUEST_FILTERS: { id: RequestFilter; label: string }[] = [
  { id: "new", label: "New" },
  { id: "invited", label: "Invited" },
  { id: "declined", label: "Declined" },
  { id: "all", label: "All" },
];

/** Still waiting for the team: new, or approved but not invited yet. */
export function isWaiting(status: AccessRequestStatus): boolean {
  return status === "new" || status === "approved";
}

export function matchesFilter(status: AccessRequestStatus, filter: RequestFilter): boolean {
  if (filter === "all") return true;
  if (filter === "new") return isWaiting(status);
  return status === filter;
}

export function filterCounts(rows: Pick<AccessRequestRow, "status">[]): Record<RequestFilter, number> {
  const counts: Record<RequestFilter, number> = { new: 0, invited: 0, declined: 0, all: rows.length };
  for (const r of rows) {
    if (isWaiting(r.status)) counts.new += 1;
    else if (r.status === "invited" || r.status === "declined") counts[r.status] += 1;
  }
  return counts;
}

/** Open on the waiting requests when there are any, otherwise on everything. */
export function defaultFilter(rows: Pick<AccessRequestRow, "status">[]): RequestFilter {
  return rows.some((r) => isWaiting(r.status)) ? "new" : "all";
}

export function wantsSampleReport(note: string | null | undefined): boolean {
  return !!note && note.trim().startsWith(SAMPLE_REPORT_MARK);
}

/** Whole days since the request came in. */
export function daysWaiting(createdAt: string, now: Date = new Date()): number {
  const ms = now.getTime() - new Date(createdAt).getTime();
  return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 86_400_000) : 0;
}

/** Where the team email sends people: the inbox on the Clients page. */
export function accessRequestsInboxUrl(appUrl: string): string {
  return `${appUrl.replace(/\/+$/, "")}/admin/clients#access-requests`;
}

/** A team note as stored: trimmed, capped, and null when empty. */
export function cleanTeamNote(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const note = value.trim().slice(0, MAX_TEAM_NOTE_LENGTH);
  return note || null;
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

export type RequestAction = "accept" | "invite" | "resend" | "decline";

/** Accepted: the team said yes and is working on the request (a category is set),
 *  but the client has no login yet. A request sent back to the inbox has no category. */
export function isAccepted(r: { status: AccessRequestStatus; category: string | null }): boolean {
  return r.status === "approved" && !!r.category;
}

/** What an admin can do with a request in its current state. Accepting tells
 *  the requester we're on it; sending access (invite) is the later step that
 *  creates the login and emails the set-password link. */
export function allowedActions(status: AccessRequestStatus, category: string | null = null): RequestAction[] {
  if (status === "invited") return ["resend"];
  if (status === "declined") return ["accept"];
  if (isAccepted({ status, category })) return ["invite", "decline"];
  return ["accept", "decline"];
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** The email the requester gets. Their name and company came from a public
 *  form, so they are escaped. reset: the same link sent later from the
 *  Clients page to set a new password (ADM-03). */
export function inviteEmail(input: { fullName: string; username: string; link: string; signInUrl: string; reset?: boolean }): {
  subject: string;
  html: string;
} {
  const firstName = input.fullName.trim().split(/\s+/)[0] || "there";
  const button =
    `<a href="${escapeHtml(input.link)}" style="display:inline-block;background:#5d5fef;color:#fff;` +
    `padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:600">Set your password</a>`;
  return {
    subject: input.reset ? "Set a new AgentSq password" : "Your AgentSq access",
    html: [
      `<p>Hi ${escapeHtml(firstName)},</p>`,
      input.reset
        ? "<p>Here is a link to set a new password for your AgentSq workspace. Your username stays the same:</p>"
        : "<p>Your AgentSq workspace is ready. Here are the credentials you sign in with:</p>",
      `<p style="margin:16px 0">Username: <strong>${escapeHtml(input.username)}</strong><br>Password: the one you choose below</p>`,
      `<p>${button}</p>`,
      `<p style="color:#666">The link works once and expires in ${SET_PASSWORD_LINK_HOURS} hour${SET_PASSWORD_LINK_HOURS === 1 ? "" : "s"}. ` +
        "If it has expired, reply to this email and we'll send a new one.</p>",
      `<p>After that, sign in at <a href="${escapeHtml(input.signInUrl)}">${escapeHtml(input.signInUrl)}</a>.</p>`,
      "<p>The AgentSq team</p>",
    ].join("\n"),
  };
}

/** The email sent when the team accepts a request, before any login exists. */
export function acceptedEmail(input: { fullName: string; company: string; sampleReport: boolean }): { subject: string; html: string } {
  const firstName = input.fullName.trim().split(/\s+/)[0] || "there";
  const company = escapeHtml(input.company.trim() || "your company");
  return {
    subject: "We're working on your AgentSq request",
    html: [
      `<p>Hi ${escapeHtml(firstName)},</p>`,
      `<p>Thanks for your request. We've accepted it and the team is working on it for ${company}.</p>`,
      input.sampleReport
        ? "<p>You asked for a sample report. We're running builder prompts for your product, three builds, and putting the results into one report.</p>"
        : "<p>We're setting up your workspace.</p>",
      "<p>We'll email you again when it's ready, along with how to sign in. There's nothing you need to do until then. If you have questions, reply to this email.</p>",
      "<p>The AgentSq team</p>",
    ].join("\n"),
  };
}

// ---- accepting a brand-new client ---------------------------------------------

/** A free category slug for a new client's company ("Acme, Inc." -> "acme-inc"),
 *  numbered when taken ("acme-inc-2"). Empty when the name has no usable letters. */
export function newClientSlug(company: string, taken: Iterable<string>): string {
  const base = company
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  if (!base) return "";
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; n < 1000; n++) {
    if (!used.has(`${base}-${n}`)) return `${base}-${n}`;
  }
  return "";
}

/** The company's domain from what they typed in the website box ("https://www.acme.com/about" -> "acme.com"). */
export function domainFromWebsite(website: string | null | undefined): string {
  const raw = (website ?? "").trim();
  if (!raw) return "";
  try {
    const host = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.toLowerCase();
    return host.includes(".") ? host.replace(/^www\./, "") : "";
  } catch {
    return "";
  }
}
