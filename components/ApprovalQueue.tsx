"use client";

import { useEffect, useState } from "react";
import { canApproveRequest, type ActionPolicy } from "@/lib/actionCore";
import type { ActionState, PreExecutionCheck } from "@/lib/actionCore";

interface ActionRequest {
  id: string;
  category: string;
  fix_title: string | null;
  action_type: string;
  target_system: string;
  payload_snapshot: Record<string, unknown>;
  requested_by: string | null;
  requester_type: string;
  requester_label: string | null;
  state: ActionState;
  approver_id: string | null;
  decision_note: string | null;
  requested_at: string;
  pre_checks: PreExecutionCheck[];
  execution_result: Record<string, unknown> | null;
  external_reference: Record<string, unknown> | null;
  rollback_capability: "automatic" | "manual" | "none";
}

interface Viewer {
  id: string;
  role: "admin" | "team" | "viewer" | "client";
  category: string | null;
}

interface AuditEvent {
  id: number;
  action_id: string | null;
  event_type: string;
  actor_role: string | null;
  actor_label: string | null;
  details: Record<string, unknown>;
  occurred_at: string;
}

const ACTION_TYPES = [
  ["google_sheets_export", "Google Sheets export"],
  ["airtable_export", "Airtable export"],
  ["slack_message", "Slack message"],
] as const;

function stateLabel(state: ActionState) {
  return state.replaceAll("_", " ");
}

export default function ApprovalQueue({ category, fixTitle, showPolicy = true }: { category: string; fixTitle?: string; showPolicy?: boolean }) {
  const [requests, setRequests] = useState<ActionRequest[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [policy, setPolicy] = useState<ActionPolicy | null>(null);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [manualInstructions, setManualInstructions] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [delegationReference, setDelegationReference] = useState("");

  async function load() {
    const query = new URLSearchParams({ category });
    if (fixTitle) query.set("fixTitle", fixTitle);
    const [requestResponse, policyResponse] = await Promise.all([
      fetch(`/api/actions?${query}`),
      fetch(`/api/actions/policy?category=${encodeURIComponent(category)}`),
    ]);
    const auditResponse = await fetch(`/api/actions/audit?category=${encodeURIComponent(category)}`);
    const [requestJson, policyJson, auditJson] = await Promise.all([requestResponse.json(), policyResponse.json(), auditResponse.json()]);
    if (requestJson.ok) {
      setRequests(requestJson.requests ?? []);
      setViewer(requestJson.viewer ?? null);
    }
    if (policyJson.ok) setPolicy(policyJson.policy ?? null);
    if (auditJson.ok) setAuditEvents(auditJson.events ?? []);
  }

  useEffect(() => {
    load().catch(() => setMessage("Couldn't load action requests."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, fixTitle]);

  async function decide(request: ActionRequest, decision: "approve" | "reject") {
    if (busy) return;
    if (decision === "approve" && !window.confirm(`Approve and execute ${request.action_type.replaceAll("_", " ")}?`)) return;
    setBusy(request.id);
    setMessage(null);
    try {
      const response = await fetch(`/api/actions/${request.id}/decision`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, decision, note: notes[request.id] ?? "" }),
      });
      const result = await response.json();
      setMessage(response.ok && result.ok ? `Action ${decision === "approve" ? "approved" : "rejected"}.` : result.error || "Decision failed.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Decision failed.");
    } finally {
      setBusy(null);
    }
  }

  async function rollback(request: ActionRequest, confirmManual = false) {
    if (busy) return;
    const prompt = confirmManual
      ? "Confirm that you completed the manual rollback instructions."
      : `Roll back ${request.action_type.replaceAll("_", " ")}?`;
    if (!window.confirm(prompt)) return;
    setBusy(request.id);
    setMessage(null);
    try {
      const response = await fetch(`/api/actions/${request.id}/rollback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, confirmManual }),
      });
      const result = await response.json();
      if (result.instructions) setManualInstructions((current) => ({ ...current, [request.id]: result.instructions }));
      setMessage(response.ok ? result.instructions ?? "Rollback completed." : result.error || "Rollback failed.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Rollback failed.");
    } finally {
      setBusy(null);
    }
  }

  async function savePolicy(next: ActionPolicy, reference?: string) {
    setBusy("policy");
    try {
      const response = await fetch("/api/actions/policy", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, ...next, ...(reference ? { reference } : {}) }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || "Policy update failed.");
      setPolicy(result.policy);
      setMessage("Approval policy saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Policy update failed.");
    } finally {
      setBusy(null);
    }
  }

  const canEditPolicy = viewer?.role === "admin" || viewer?.role === "client";
  const visibleRequests = fixTitle ? requests : requests;

  return (
    <div className="space-y-4">
      {showPolicy && policy && canEditPolicy && (
        <section className="border-b border-border pb-4">
          <h3 className="text-xs font-semibold uppercase text-muted">Approval policy</h3>
          {viewer?.role === "client" ? (
            <div className="mt-2 flex flex-wrap gap-4 text-xs text-ink">
              {(["team", "admin"] as const).map((role) => (
                <label key={role} className="flex items-center gap-2">
                  <input type="checkbox" checked={policy.delegated_roles.includes(role)} disabled={busy === "policy"} onChange={(event) => savePolicy({ ...policy, delegated_roles: event.target.checked ? [...policy.delegated_roles, role] : policy.delegated_roles.filter((item) => item !== role) })} />
                  Allow {role} approval
                </label>
              ))}
            </div>
          ) : (
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <div className="space-y-1.5 text-xs text-ink">
                {ACTION_TYPES.map(([type, label]) => (
                  <label key={type} className="flex items-center gap-2">
                    <input type="checkbox" checked={policy.require_approval.includes(type)} disabled={busy === "policy"} onChange={(event) => savePolicy({ ...policy, require_approval: event.target.checked ? [...policy.require_approval, type] : policy.require_approval.filter((item) => item !== type) })} />
                    Require approval: {label}
                  </label>
                ))}
              </div>
              <div className="space-y-1.5 text-xs text-ink">
                {(["client", "team", "admin"] as const).map((role) => (
                  <label key={role} className="flex items-center gap-2">
                    <input type="checkbox" checked={policy.approver_roles.includes(role)} disabled={busy === "policy"} onChange={(event) => savePolicy({ ...policy, approver_roles: event.target.checked ? [...policy.approver_roles, role] : policy.approver_roles.filter((item) => item !== role) })} />
                    Permit {role} role (delegation still requires client opt-in)
                  </label>
                ))}
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={policy.allow_self_approval} disabled={busy === "policy"} onChange={(event) => savePolicy({ ...policy, allow_self_approval: event.target.checked })} />
                  Allow requester self-approval
                </label>
              </div>
              <div className="space-y-1.5 text-xs text-ink sm:col-span-2">
                <p className="text-muted">
                  Delegated approval on the client&apos;s behalf
                  {policy.delegation ? ` (enabled by an admin, reference: ${policy.delegation.reference})` : ""}. The client is notified by email.
                </p>
                <input
                  value={delegationReference}
                  onChange={(event) => setDelegationReference(event.target.value)}
                  placeholder="Reference (ticket, email or agreement) - required to enable"
                  aria-label="Delegation reference"
                  className="w-full rounded-md border border-border bg-surface px-2 py-1 text-xs text-ink outline-none focus:border-accent"
                />
                <div className="flex flex-wrap gap-4">
                  {(["team", "admin"] as const).map((role) => (
                    <label key={role} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={policy.delegated_roles.includes(role)}
                        disabled={busy === "policy" || (!policy.delegated_roles.includes(role) && !delegationReference.trim())}
                        onChange={(event) => savePolicy(
                          { ...policy, delegated_roles: event.target.checked ? [...policy.delegated_roles, role] : policy.delegated_roles.filter((item) => item !== role) },
                          event.target.checked ? delegationReference.trim() : undefined
                        )}
                      />
                      Allow {role} approval
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-xs font-semibold uppercase text-muted">{fixTitle ? "Related action requests" : "Action requests"}</h3>
        <span className="text-[11px] text-muted">{visibleRequests.length} recorded</span>
      </div>
      {message && <p role="status" className="text-xs text-muted">{message}</p>}
      {visibleRequests.length === 0 ? (
        <p className="text-xs text-muted">No action requests recorded.</p>
      ) : (
        <ul className="divide-y divide-border">
          {visibleRequests.map((request) => {
            const allowed = !!viewer && !!policy && canApproveRequest({
              actorRole: viewer.role,
              actorCategory: viewer.category,
              category: request.category,
              requesterId: request.requested_by,
              actorId: viewer.id,
              policy,
            });
            return (
              <li key={request.id} className="space-y-2 py-3 first:pt-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                  <span className="font-medium text-ink">{request.action_type.replaceAll("_", " ")}</span>
                  <span className="text-muted">to {request.target_system}</span>
                  <span className="rounded border border-border px-1.5 py-0.5 text-[10px] capitalize text-muted">{stateLabel(request.state)}</span>
                  {request.fix_title && <span className="text-muted">· {request.fix_title}</span>}
                </div>
                <p className="text-[11px] text-muted">Requested {new Date(request.requested_at).toLocaleString()} by {request.requester_label || request.requester_type}</p>
                <details className="text-[11px]">
                  <summary className="cursor-pointer text-muted">Payload and checks</summary>
                  <pre className="mt-1 max-h-40 overflow-auto rounded bg-bg p-2 text-[10px] text-ink">{JSON.stringify(request.payload_snapshot, null, 2)}</pre>
                  <ul className="mt-2 space-y-1">
                    {request.pre_checks?.map((check, index) => <li key={`${check.name}-${index}`} className={check.status === "fail" ? "text-red-600" : check.status === "warn" ? "text-amber-700" : "text-muted"}>{check.status.toUpperCase()}: {check.message}</li>)}
                  </ul>
                </details>
                {request.decision_note && <p className="text-[11px] text-muted">Decision note: {request.decision_note}</p>}
                <details className="text-[11px]">
                  <summary className="cursor-pointer text-muted">Audit history</summary>
                  <ul className="mt-1 space-y-1 border-l border-border pl-3">
                    {auditEvents.filter((event) => event.action_id === request.id).map((event) => (
                      <li key={event.id} className="text-muted">
                        <span className="font-medium text-ink">{event.event_type.replaceAll("_", " ")}</span>
                        <span> · {event.actor_label || event.actor_role || "system"} · {new Date(event.occurred_at).toLocaleString()}</span>
                        {Object.keys(event.details ?? {}).length > 0 && <pre className="mt-1 max-h-24 overflow-auto rounded bg-bg p-1.5 text-[10px]">{JSON.stringify(event.details, null, 2)}</pre>}
                      </li>
                    ))}
                    {!auditEvents.some((event) => event.action_id === request.id) && <li>No audit events loaded.</li>}
                  </ul>
                </details>
                {!!request.execution_result?.error && <p className="text-[11px] text-red-600">{String(request.execution_result.error)}</p>}
                {!!request.external_reference?.url && <a className="text-[11px] text-accent underline" href={String(request.external_reference.url)} target="_blank" rel="noreferrer">Open target</a>}
                {request.state === "requested" && allowed && (
                  <div className="space-y-2">
                    <textarea value={notes[request.id] ?? ""} onChange={(event) => setNotes((current) => ({ ...current, [request.id]: event.target.value }))} rows={2} placeholder="Decision note (required)" className="w-full resize-y rounded border border-border bg-surface px-2 py-1.5 text-xs text-ink" />
                    <div className="flex gap-2">
                      <button type="button" disabled={!!busy || !notes[request.id]?.trim()} onClick={() => decide(request, "approve")} className="rounded bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-ink disabled:opacity-50">Approve</button>
                      <button type="button" disabled={!!busy || !notes[request.id]?.trim()} onClick={() => decide(request, "reject")} className="rounded border border-border px-2.5 py-1 text-[11px] text-ink disabled:opacity-50">Reject</button>
                    </div>
                  </div>
                )}
                {(request.state === "succeeded" || (request.state === "failed" && !!request.external_reference && Object.keys(request.external_reference).length > 0)) && request.rollback_capability !== "none" && allowed && (
                  <div className="space-y-2">
                    {manualInstructions[request.id] && <p className="rounded border border-amber-300 bg-amber-50 p-2 text-[11px] text-amber-900">{manualInstructions[request.id]}</p>}
                    <button type="button" disabled={!!busy} onClick={() => rollback(request, !!manualInstructions[request.id])} className="rounded border border-border px-2.5 py-1 text-[11px] text-ink disabled:opacity-50">
                      {manualInstructions[request.id] ? "Confirm manual rollback complete" : request.rollback_capability === "manual" ? "Show rollback instructions" : request.state === "failed" ? "Clean up partial action" : "Roll back"}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
