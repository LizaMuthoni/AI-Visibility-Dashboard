/** Fix notifications (IMP-08): tell the client when a fix needs them, so they
 *  don't have to log in to find out. Three events - a fix waiting for their
 *  approval, a draft coming back, a retest result - each sent once, straight
 *  away or in a daily digest, by email and (if they want) Slack.
 *
 *  Settings belong to the client's login. A category has one shared login
 *  today (ADM-03), whose username isn't a real inbox, so the settings name
 *  the addresses to write to; by default the people invited to it.
 *
 *  Pure functions only - lib/fixNotify.ts records, sends and digests. */

export type NotifyKind = "approval_needed" | "draft_returned" | "retest_finished";
export type NotifyMode = "immediate" | "daily" | "off";

export const NOTIFY_MODES: NotifyMode[] = ["immediate", "daily", "off"];
export const MAX_NOTIFY_EMAILS = 10;

export interface NotifySettings {
  mode: NotifyMode;
  /** Addresses to email; empty = the people invited to this login. */
  emails: string[];
  slack: boolean;
}

export const DEFAULT_NOTIFY_SETTINGS: NotifySettings = { mode: "immediate", emails: [], slack: true };

export interface FixEvent {
  category: string;
  fixTitle: string;
  kind: NotifyKind;
  /** One message per key, e.g. "draft:41" - repeats of the same event are dropped. */
  eventKey: string;
  /** One line on what happened, e.g. "Draft version 2 from the AgentSq optimization agent." */
  summary: string;
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Splits and checks a typed list of addresses; null with the reason when one is bad. */
export function parseNotifyEmails(input: string): { emails: string[]; error: string | null } {
  const emails = [...new Set(input.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))];
  const bad = emails.find((e) => !EMAIL.test(e));
  if (bad) return { emails: [], error: `"${bad}" doesn't look like an email address.` };
  if (emails.length > MAX_NOTIFY_EMAILS) return { emails: [], error: `Use at most ${MAX_NOTIFY_EMAILS} addresses.` };
  return { emails, error: null };
}

/** Who gets the email: the addresses in the settings, else the people invited. */
export function notifyRecipients(settings: NotifySettings, invitedEmails: string[]): string[] {
  const list = settings.emails.length > 0 ? settings.emails : invitedEmails;
  return [...new Set(list.map((e) => e.trim().toLowerCase()).filter((e) => EMAIL.test(e)))];
}

export function fixLink(appUrl: string, category: string, fixTitle: string): string {
  const params = new URLSearchParams({ category, fix: fixTitle, tab: "track" });
  return `${appUrl.replace(/\/+$/, "")}/fixes?${params}`;
}

const HEADLINES: Record<NotifyKind, string> = {
  approval_needed: "is waiting for your approval",
  draft_returned: "has a draft ready for you",
  retest_finished: "has a retest result",
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function settingsNote(appUrl: string, category: string): string {
  const url = `${appUrl.replace(/\/+$/, "")}/fixes?${new URLSearchParams({ category })}`;
  return `<p style="color:#666;font-size:12px">You get these because of your AgentSq notification settings. Change them, or switch to a daily digest, on the <a href="${escapeHtml(url)}">Fix list</a>.</p>`;
}

/** The email for one event. */
export function eventEmail(event: FixEvent, appUrl: string, brand: string): { subject: string; html: string } {
  const link = fixLink(appUrl, event.category, event.fixTitle);
  return {
    subject: `AgentSq: "${event.fixTitle}" ${HEADLINES[event.kind]}`,
    html: [
      `<p>A ${escapeHtml(brand)} fix ${HEADLINES[event.kind]}.</p>`,
      `<p><strong>${escapeHtml(event.fixTitle)}</strong><br>${escapeHtml(event.summary)}</p>`,
      `<p><a href="${escapeHtml(link)}">Open the fix</a></p>`,
      settingsNote(appUrl, event.category),
    ].join("\n"),
  };
}

/** The Slack line for one event. */
export function eventSlackText(event: FixEvent, appUrl: string): string {
  return `"${event.fixTitle}" ${HEADLINES[event.kind]}. ${event.summary} ${fixLink(appUrl, event.category, event.fixTitle)}`;
}

/** One email for a day's events, grouped by kind. */
export function digestEmail(events: FixEvent[], appUrl: string, brand: string): { subject: string; html: string } {
  const sections = (Object.keys(HEADLINES) as NotifyKind[])
    .map((kind) => {
      const list = events.filter((e) => e.kind === kind);
      if (list.length === 0) return "";
      const title = { approval_needed: "Waiting for your approval", draft_returned: "Drafts ready", retest_finished: "Retest results" }[kind];
      const items = list
        .map((e) => `<li><a href="${escapeHtml(fixLink(appUrl, e.category, e.fixTitle))}">${escapeHtml(e.fixTitle)}</a>: ${escapeHtml(e.summary)}</li>`)
        .join("");
      return `<h3 style="margin:16px 0 4px">${title} (${list.length})</h3><ul>${items}</ul>`;
    })
    .join("\n");
  return {
    subject: `AgentSq: ${events.length} fix update${events.length === 1 ? "" : "s"} for ${brand}`,
    html: [`<p>Here is what happened to your ${escapeHtml(brand)} fixes since yesterday.</p>`, sections, settingsNote(appUrl, events[0]?.category ?? "")].join("\n"),
  };
}
