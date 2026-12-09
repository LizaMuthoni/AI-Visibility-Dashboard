/** One fix's history (IMP-10): status changes, drafts, routes, help requests,
 *  retests and approval-flow events, merged in date order, each with who did
 *  it and when.
 *
 *  Clients see their own people by email, the team as "AgentSq team", and
 *  none of the internal detail: check results, error messages, or who on the
 *  team owns a request. Staff see all of it. Nobody sees the assistant's
 *  internal_* audit events: each one repeats a status change or draft that
 *  is already listed.
 *
 *  Pure functions only - app/api/fixes/history/route.ts loads the rows. */

import { checkRetest } from "./retestSafeguards";

export type HistoryAudience = "client" | "staff";
export type ActorKind = "client" | "team" | "assistant" | "agent" | "system";

export interface HistoryEntry {
  at: string;
  who: { kind: ActorKind; label: string };
  what: string;
  detail: string | null;
  link: string | null;
}

export interface StatusChange {
  status: string;
  note: string | null;
  created_at: string;
  changed_by_type: "user" | "assistant" | "system" | null;
  changed_by_label: string | null;
}

export interface DraftRow {
  version: number;
  route: string | null;
  created_by: string | null;
  created_at: string;
  approved_at: string | null;
  approved_by: string | null;
  applied_at: string | null;
  applied_reference: string | null;
}

export interface RouteAttemptRow {
  route: "agent" | "own_llm" | "activation";
  status: string;
  started_at: string;
  handoff_sent_at: string | null;
  draft_returned_at: string | null;
  implemented_at: string | null;
  ended_at: string | null;
}

export interface HelpRequestRow {
  requester_email: string | null;
  message: string | null;
  status: string;
  deliverable_note: string | null;
  completion_evidence: string | null;
  blockers: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface RetestRow {
  created_at: string;
  result: string;
  change_live_at: string | null;
  baseline_computed_at: string | null;
  retest_computed_at: string | null;
  baseline_run_id: string | null;
  retest_run_id: string | null;
}

export interface AuditRow {
  action_type: string;
  event_type: string;
  actor_role: string | null;
  actor_label: string | null;
  details: Record<string, unknown> | null;
  occurred_at: string;
}

export interface HistorySources {
  statusChanges: StatusChange[];
  drafts: DraftRow[];
  routeAttempts: RouteAttemptRow[];
  helpRequests: HelpRequestRow[];
  retests: RetestRow[];
  audit: AuditRow[];
}

const STATUS_LABELS: Record<string, string> = { open: "Open", in_progress: "In progress", done: "Done", ignored: "Ignored" };
const ROUTE_NAMES: Record<RouteAttemptRow["route"], string> = {
  agent: "the AgentSq optimization agent",
  own_llm: "your own LLM",
  activation: "the AgentSq activation team",
};
const RESULT_LABELS: Record<string, string> = { improved: "Improved", no_change: "No material change", regressed: "Regressed" };

// lib/actionExecutors.ts action types, and the approval-flow steps clients see.
export const ACTION_NAMES: Record<string, string> = {
  github_issue: "GitHub issue",
  google_sheets_export: "Google Sheets export",
  airtable_export: "Airtable export",
  slack_message: "Slack message",
  help_email: "Help email",
  refresh_dispatch: "Data refresh",
  client_notification: "Notification email",
};
const EVENT_WORDS: Record<string, string> = {
  requested: "requested",
  approved: "approved",
  approved_automatically: "approved automatically by your policy",
  rejected: "rejected",
  execution_succeeded: "done",
  execution_failed: "failed",
  rollback_succeeded: "undone",
  rollback_failed: "couldn't be undone",
  manual_rollback_confirmed: "undone by hand",
};

const ASSISTANT_LABELS = new Set(["connected assistant", "mcp assistant token"]);

/** Approval-flow steps a client sees; the rest (checks, starts, rollback instructions) are staff only. */
const CLIENT_AUDIT_EVENTS = new Set([
  "requested",
  "approved",
  "approved_automatically",
  "rejected",
  "execution_succeeded",
  "execution_failed",
  "rollback_succeeded",
  "rollback_failed",
  "manual_rollback_confirmed",
]);

function humanize(id: string): string {
  const words = id.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export interface WhoContext {
  audience: HistoryAudience;
  /** Lower-cased emails of AgentSq team members. */
  teamEmails: Set<string>;
}

/** A person, assistant or system by the label stored with the event. */
export function whoFromLabel(label: string | null, type: "user" | "assistant" | "system" | null, ctx: WhoContext): HistoryEntry["who"] {
  const raw = label?.trim() ?? "";
  if (type === "assistant" || ASSISTANT_LABELS.has(raw.toLowerCase())) {
    return { kind: "assistant", label: ctx.audience === "client" ? "Your assistant" : raw || "Assistant" };
  }
  if (type === "system") return { kind: "system", label: ctx.audience === "client" ? "AgentSq" : raw || "System" };
  if (raw && ctx.teamEmails.has(raw.toLowerCase())) {
    return { kind: "team", label: ctx.audience === "client" ? "AgentSq team" : raw };
  }
  if (!raw) return { kind: "system", label: "AgentSq" };
  return { kind: "client", label: raw };
}

function whoFromRole(role: string | null, label: string | null, ctx: WhoContext): HistoryEntry["who"] {
  switch (role) {
    case "admin":
    case "team":
    case "viewer":
      return { kind: "team", label: ctx.audience === "client" ? "AgentSq team" : label || "AgentSq team" };
    case "assistant":
      return whoFromLabel(label, "assistant", ctx);
    case "system":
      return { kind: "system", label: ctx.audience === "client" ? "AgentSq" : label || "System" };
    default:
      return whoFromLabel(label, "user", ctx);
  }
}

function linkOf(value: unknown): string | null {
  return typeof value === "string" && /^https?:\/\//.test(value) ? value : null;
}

export function buildFixHistory(sources: HistorySources, ctx: WhoContext): HistoryEntry[] {
  const staff = ctx.audience === "staff";
  const entries: HistoryEntry[] = [];
  const add = (at: string | null, who: HistoryEntry["who"], what: string, detail: string | null = null, link: string | null = null) => {
    if (at) entries.push({ at, who, what, detail: detail?.trim() || null, link });
  };

  for (const s of sources.statusChanges) {
    add(s.created_at, whoFromLabel(s.changed_by_label, s.changed_by_type, ctx), `Status set to ${STATUS_LABELS[s.status] ?? humanize(s.status)}`, s.note);
  }

  for (const d of sources.drafts) {
    const by = whoFromLabel(d.created_by, null, ctx);
    add(d.created_at, by, `Draft version ${d.version} written`);
    add(d.approved_at, whoFromLabel(d.approved_by, null, ctx), `Draft version ${d.version} approved`);
    add(d.applied_at, by, `Draft version ${d.version} published`, linkOf(d.applied_reference) ? null : d.applied_reference, linkOf(d.applied_reference));
  }

  for (const a of sources.routeAttempts) {
    const who: HistoryEntry["who"] =
      a.route === "agent"
        ? { kind: "agent", label: "AgentSq agent" }
        : a.route === "own_llm"
          ? { kind: "assistant", label: staff ? "Own LLM" : "Your assistant" }
          : { kind: "team", label: "AgentSq team" };
    add(a.started_at, who, `Work started with ${ROUTE_NAMES[a.route]}`);
    add(a.handoff_sent_at, who, "Handed off");
    add(a.draft_returned_at, who, "Draft returned");
    add(a.implemented_at, who, "Change implemented");
    if (a.status === "superseded" || a.status === "abandoned") add(a.ended_at, who, a.status === "superseded" ? "Replaced by another route" : "Stopped");
  }

  for (const h of sources.helpRequests) {
    add(h.created_at, whoFromLabel(h.requester_email, "user", ctx), "Asked the AgentSq team for help", h.message);
    if (staff && h.blockers) add(h.created_at, { kind: "team", label: "AgentSq team" }, "Blockers noted", h.blockers);
    add(h.resolved_at, { kind: "team", label: "AgentSq team" }, "Team delivered the change", h.deliverable_note, linkOf(h.completion_evidence));
  }

  for (const r of sources.retests) {
    add(r.created_at, { kind: "system", label: "AgentSq" }, "Retest started");
    if (r.retest_computed_at && r.result !== "pending") {
      const check = checkRetest(r);
      add(
        r.retest_computed_at,
        { kind: "system", label: "AgentSq" },
        check.reportable ? `Retest result: ${RESULT_LABELS[r.result] ?? humanize(r.result)}` : "Retest compared, but not a result",
        check.reportable ? (check.warnings[0] ?? null) : check.problems[0]
      );
    }
  }

  for (const e of sources.audit) {
    if (e.event_type.startsWith("internal_")) continue;
    // A notification (IMP-08) shows once, when it went out or failed, not its every step.
    if (e.action_type === "client_notification" && e.event_type !== "execution_succeeded" && e.event_type !== "execution_failed") continue;
    if (!staff && !CLIENT_AUDIT_EVENTS.has(e.event_type)) continue;
    const details = e.details ?? {};
    const note = typeof details.note === "string" ? details.note : null;
    const error = typeof details.error === "string" ? details.error : null;
    add(
      e.occurred_at,
      whoFromRole(e.actor_role, e.actor_label, ctx),
      e.action_type === "client_notification" && e.event_type === "execution_succeeded"
        ? "Notification email sent"
        : `${ACTION_NAMES[e.action_type] ?? humanize(e.action_type)} ${EVENT_WORDS[e.event_type] ?? humanize(e.event_type).toLowerCase()}`,
      note ?? (staff ? error : null),
      linkOf(details.external_reference)
    );
  }

  return entries.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
