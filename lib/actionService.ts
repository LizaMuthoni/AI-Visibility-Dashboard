import {
  canApproveRequest,
  canRejectRequest,
  DEFAULT_ACTION_POLICY,
  evaluateRequestChecks,
  checksBlockExecution,
  requiresApproval,
  transitionActionState,
  type ActionPolicy,
  type ActionState,
  type PreExecutionCheck,
} from "./actionCore";
import { logActionAudit, type ActionActor } from "./actionAudit";
import { ActionExecutionError, getActionExecutor, type ActionExecutionContext } from "./actionExecutors";
import { makeFixReference } from "./fixReference";
import { hashIssuedToken } from "./secretCrypto";
import { supabase } from "./supabase";

export type ActionRequestRow = {
  id: string;
  category: string;
  fix_ref: string | null;
  fix_title: string | null;
  action_type: string;
  target_system: string;
  payload_snapshot: Record<string, unknown>;
  requested_by: string | null;
  requester_type: string;
  requester_label: string | null;
  state: ActionState;
  approver_id: string | null;
  approver_role: string | null;
  decision_note: string | null;
  requested_at: string;
  approved_at: string | null;
  rejected_at: string | null;
  started_at: string | null;
  finished_at: string | null;
  rolled_back_at: string | null;
  pre_checks: PreExecutionCheck[];
  execution_result: Record<string, unknown> | null;
  external_reference: Record<string, unknown> | null;
  rollback_capability: "automatic" | "manual" | "none";
  rollback_snapshot: Record<string, unknown> | null;
  idempotency_key: string;
};

function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJson);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => [key, sortJson(child)]));
  }
  return value;
}

export async function getApprovalPolicy(category: string): Promise<ActionPolicy> {
  const { data, error } = await supabase.from("approval_policies").select("policy_json").eq("category", category).maybeSingle();
  if (error || !data?.policy_json) return { ...DEFAULT_ACTION_POLICY, require_approval: [...DEFAULT_ACTION_POLICY.require_approval], approver_roles: [...DEFAULT_ACTION_POLICY.approver_roles], delegated_roles: [] };
  try {
    const stored = typeof data.policy_json === "string" ? JSON.parse(data.policy_json) : data.policy_json;
    return {
      ...DEFAULT_ACTION_POLICY,
      ...stored,
      require_approval: Array.isArray(stored.require_approval) ? stored.require_approval : [...DEFAULT_ACTION_POLICY.require_approval],
      approver_roles: Array.isArray(stored.approver_roles) ? stored.approver_roles : ["client"],
      delegated_roles: Array.isArray(stored.delegated_roles) ? stored.delegated_roles : [],
    } as ActionPolicy;
  } catch {
    return { ...DEFAULT_ACTION_POLICY, require_approval: [...DEFAULT_ACTION_POLICY.require_approval], approver_roles: ["client"], delegated_roles: [] };
  }
}

export async function saveApprovalPolicy(category: string, policy: ActionPolicy, updatedBy: string): Promise<void> {
  const { error } = await supabase.from("approval_policies").upsert({
    category,
    policy_json: policy,
    updated_by: updatedBy,
    updated_at: new Date().toISOString(),
  }, { onConflict: "category" });
  if (error) throw new Error(`Failed to save approval policy: ${error.message}`);
}

export function duplicateStates(executor: { repeatable?: boolean }): ActionState[] {
  return executor.repeatable ? ["requested", "approved", "executing"] : ["requested", "approved", "executing", "succeeded"];
}

async function runChecks(context: ActionExecutionContext, idempotencyKey: string, actionId?: string) {
  const executor = getActionExecutor(context.actionType);
  let credential: { status: "pass" | "warn" | "fail"; message: string } = { status: "pass", message: "No credential check was required." };
  try {
    credential = await executor.checkCredential(context);
  } catch {
    credential = { status: "fail", message: "Credential validation failed unexpectedly." };
  }
  // Pending requests count as duplicates too, so an identical second request
  // never reaches the approval queue. Succeeded requests block only actions
  // that are not repeatable (exports can be re-run with fresh data).
  const { data: duplicates } = await supabase.from("action_requests").select("id")
    .eq("category", context.category)
    .eq("idempotency_key", idempotencyKey)
    .in("state", duplicateStates(executor));
  const duplicateExists = (duplicates ?? []).some((row) => row.id !== actionId);
  const checks = evaluateRequestChecks({
    category: context.category,
    payloadCategory: typeof context.payload.category === "string" ? context.payload.category : undefined,
    payload: context.payload,
    maxPayloadBytes: executor.maxPayloadBytes,
    credentialStatus: credential.status,
    credentialMessage: credential.message,
    duplicateExists,
  });
  return { executor, checks };
}

function contextFromRow(row: ActionRequestRow): ActionExecutionContext {
  return {
    id: row.id,
    category: row.category,
    actionType: row.action_type,
    targetSystem: row.target_system,
    fixTitle: row.fix_title,
    payload: row.payload_snapshot,
  };
}

async function updateRequest(id: string, category: string, update: Record<string, unknown>, expectedState?: ActionState) {
  let query = supabase.from("action_requests").update({ ...update, updated_at: new Date().toISOString() }).eq("id", id).eq("category", category);
  if (expectedState) query = query.eq("state", expectedState);
  const { data, error } = await query.select("*").maybeSingle();
  if (error?.code === "23505") throw new Error("An identical action is already in progress or completed.");
  if (error || !data) throw new Error(error?.message ?? "Action request state changed; reload and try again.");
  return data as ActionRequestRow;
}

export async function requestAction(input: {
  category: string;
  fixTitle?: string | null;
  actionType: string;
  payload: Record<string, unknown>;
  actor: ActionActor;
  forceApproval?: boolean;
}) {
  const executor = getActionExecutor(input.actionType);
  const fixTitle = input.fixTitle?.trim() || null;
  const fixRef = makeFixReference(input.category, fixTitle);
  const material = JSON.stringify(sortJson({ category: input.category, fixRef, actionType: input.actionType, target: executor.targetSystem, payload: input.payload }));
  const idempotencyKey = await hashIssuedToken(material);
  const context: ActionExecutionContext = {
    id: "pending",
    category: input.category,
    actionType: input.actionType,
    targetSystem: executor.targetSystem,
    fixTitle,
    payload: input.payload,
  };
  const { checks } = await runChecks(context, idempotencyKey);
  const payloadCheck = executor.validatePayload(context);
  checks.push({ name: "payload_schema", ...payloadCheck });
  let rollbackSnapshot: Record<string, unknown> = {};
  try {
    rollbackSnapshot = await executor.capturePreChange(context);
  } catch {
    checks.push({ name: "pre_change_snapshot", status: "fail", message: "Could not capture the required pre-change snapshot." });
  }

  const policy = await getApprovalPolicy(input.category);
  const approvalRequired = input.forceApproval || requiresApproval(input.actionType, input.actor.role, policy, executor.clientControlled);
  const blocked = checksBlockExecution(checks);
  const initialState: ActionState = blocked ? "failed" : approvalRequired ? "requested" : "requested";
  const { data, error } = await supabase.from("action_requests").insert({
    category: input.category,
    fix_ref: fixRef,
    fix_title: fixTitle,
    action_type: input.actionType,
    target_system: executor.targetSystem,
    payload_snapshot: input.payload,
    requested_by: input.actor.id,
    requester_type: input.actor.role === "assistant" ? "assistant" : input.actor.role === "system" ? "system" : "user",
    requester_label: input.actor.label,
    state: initialState,
    pre_checks: checks,
    execution_result: blocked ? { error: "A pre-execution check failed." } : null,
    rollback_capability: executor.rollbackCapability,
    rollback_snapshot: rollbackSnapshot,
    idempotency_key: idempotencyKey,
    ...(blocked ? { finished_at: new Date().toISOString() } : {}),
  }).select("*").single();

  if (error || !data) {
    const { data: existing } = await supabase.from("action_requests").select("*")
      .eq("category", input.category).eq("idempotency_key", idempotencyKey)
      .in("state", ["approved", "executing", "succeeded"]).maybeSingle();
    if (existing) return { request: existing as ActionRequestRow, pending: existing.state === "approved" || existing.state === "executing", duplicate: true };
    throw new Error(`Failed to create action request: ${error?.message ?? "unknown error"}`);
  }

  const request = data as ActionRequestRow;
  await logActionAudit({ actionId: request.id, category: input.category, fixTitle, actionType: input.actionType, eventType: "requested", actor: input.actor, details: { target_system: executor.targetSystem, approval_required: approvalRequired } });
  await logActionAudit({ actionId: request.id, category: input.category, fixTitle, actionType: input.actionType, eventType: blocked ? "checks_failed" : "checks_completed", actor: input.actor, details: { checks } });

  if (!blocked && approvalRequired && fixTitle && input.actor.role !== "client" && policy.approver_roles.includes("client")) {
    // IMP-08: the client can approve this, so tell them it's waiting.
    const { notifyFixEvent } = await import("./fixNotify");
    const { ACTION_NAMES } = await import("./fixHistory");
    await notifyFixEvent({
      category: input.category,
      fixTitle,
      kind: "approval_needed",
      eventKey: `action:${request.id}`,
      summary: `${ACTION_NAMES[input.actionType] ?? input.actionType} needs your approval before it runs.`,
    });
  }
  if (blocked || approvalRequired) return { request, pending: !blocked, duplicate: false };
  const approved = await updateRequest(request.id, input.category, { state: transitionActionState("requested", "approved"), approved_at: new Date().toISOString(), approver_role: "system", decision_note: "Approval not required by category policy." }, "requested");
  await logActionAudit({ actionId: request.id, category: input.category, fixTitle, actionType: input.actionType, eventType: "approved_automatically", actor: { id: null, role: "system", category: input.category, label: "policy" } });
  const completed = await executeApprovedAction(approved, { id: null, role: "system", category: input.category, label: "policy" });
  return { request: completed, pending: false, duplicate: false };
}

export async function executeApprovedAction(row: ActionRequestRow, actor: ActionActor): Promise<ActionRequestRow> {
  if (row.state !== "approved") throw new Error("Only approved actions can execute.");
  const context = contextFromRow(row);
  const { executor, checks } = await runChecks(context, row.idempotency_key, row.id);
  checks.push({ name: "payload_schema", ...executor.validatePayload(context) });
  const updatedChecks = [...(row.pre_checks ?? []), ...checks.map((check) => ({ ...check, name: `execution_${check.name}` }))];
  await logActionAudit({ actionId: row.id, category: row.category, fixTitle: row.fix_title, actionType: row.action_type, eventType: checksBlockExecution(checks) ? "execution_checks_failed" : "execution_checks_completed", actor, details: { checks } });
  if (checksBlockExecution(checks)) {
    const executing = await updateRequest(row.id, row.category, { state: transitionActionState("approved", "executing") }, "approved");
    const failed = await updateRequest(executing.id, executing.category, {
      state: transitionActionState("executing", "failed"), pre_checks: updatedChecks,
      execution_result: { error: "An execution-time pre-check failed." }, finished_at: new Date().toISOString(),
    }, "executing");
    await logActionAudit({ actionId: row.id, category: row.category, fixTitle: row.fix_title, actionType: row.action_type, eventType: "execution_failed", actor, details: { reason: "execution_precheck_failed", checks } });
    return failed;
  }

  const executing = await updateRequest(row.id, row.category, {
    state: transitionActionState("approved", "executing"), started_at: new Date().toISOString(), pre_checks: updatedChecks,
  }, "approved");
  await logActionAudit({ actionId: row.id, category: row.category, fixTitle: row.fix_title, actionType: row.action_type, eventType: "execution_started", actor });
  try {
    const result = await executor.execute(context);
    if (row.action_type === "github_issue" && row.fix_title && result.externalReference.url) {
      try {
        const { setFixIssueUrl, advanceFixChangeState } = await import("./supabase");
        await setFixIssueUrl(row.category, row.fix_title, String(result.externalReference.url));
        await advanceFixChangeState(row.category, row.fix_title, "handoff_sent", { issue_url: String(result.externalReference.url) });
      } catch {
        // The issue is already created; the action record retains its canonical URL.
      }
    }
    const succeeded = await updateRequest(executing.id, executing.category, {
      state: transitionActionState("executing", "succeeded"),
      execution_result: result.result,
      external_reference: result.externalReference,
      rollback_snapshot: result.rollbackSnapshot,
      finished_at: new Date().toISOString(),
    }, "executing");
    await logActionAudit({ actionId: row.id, category: row.category, fixTitle: row.fix_title, actionType: row.action_type, eventType: "execution_succeeded", actor, details: { external_reference: result.externalReference, result: result.result } });
    return succeeded;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const partial = error instanceof ActionExecutionError ? error : null;
    const failed = await updateRequest(executing.id, executing.category, {
      state: transitionActionState("executing", "failed"),
      execution_result: { error: message, partial_external_resources: !!partial },
      ...(partial ? { external_reference: partial.externalReference, rollback_snapshot: partial.rollbackSnapshot } : {}),
      finished_at: new Date().toISOString(),
    }, "executing");
    await logActionAudit({ actionId: row.id, category: row.category, fixTitle: row.fix_title, actionType: row.action_type, eventType: "execution_failed", actor, details: { error: message, partial_external_resources: partial?.externalReference ?? null } });
    return failed;
  }
}

export async function decideAction(input: {
  actionId: string;
  category: string;
  decision: "approve" | "reject";
  note?: string;
  actor: ActionActor;
}) {
  const { data, error } = await supabase.from("action_requests").select("*").eq("id", input.actionId).eq("category", input.category).maybeSingle();
  if (error || !data) throw new Error("Action request not found in this category.");
  const row = data as ActionRequestRow;
  const policy = await getApprovalPolicy(input.category);
  const permitted = input.decision === "reject"
    ? canRejectRequest({ actorRole: input.actor.role, actorCategory: input.actor.category, category: input.category })
    : canApproveRequest({
      actorRole: input.actor.role,
      actorCategory: input.actor.category,
      category: input.category,
      requesterId: row.requested_by,
      actorId: input.actor.id ?? "",
      policy,
    });
  if (!permitted) throw new Error(`You are not permitted to ${input.decision} this action request.`);
  if (row.requester_type === "assistant" && input.actor.role === "assistant") throw new Error("Assistant-requested actions require a human approver.");
  if (row.state !== "requested") throw new Error(`Action request is already ${row.state}.`);
  if (!input.note?.trim()) throw new Error("A decision note is required to approve or reject an action.");

  const next = input.decision === "approve" ? transitionActionState("requested", "approved") : transitionActionState("requested", "rejected");
  const updated = await updateRequest(row.id, row.category, {
    state: next,
    approver_id: input.actor.id,
    approver_role: input.actor.role,
    decision_note: input.note?.trim() || null,
    ...(input.decision === "approve" ? { approved_at: new Date().toISOString() } : { rejected_at: new Date().toISOString() }),
  }, "requested");
  await logActionAudit({ actionId: row.id, category: row.category, fixTitle: row.fix_title, actionType: row.action_type, eventType: input.decision === "approve" ? "approved" : "rejected", actor: input.actor, details: { note: input.note?.trim() || null } });
  return input.decision === "approve" ? executeApprovedAction(updated, input.actor) : updated;
}

export async function rollbackAction(input: { actionId: string; category: string; actor: ActionActor; confirmManual?: boolean }) {
  const { data, error } = await supabase.from("action_requests").select("*").eq("id", input.actionId).eq("category", input.category).maybeSingle();
  if (error || !data) throw new Error("Action request not found in this category.");
  const row = data as ActionRequestRow;
  const policy = await getApprovalPolicy(input.category);
  if (!canApproveRequest({ actorRole: input.actor.role, actorCategory: input.actor.category, category: input.category, requesterId: null, actorId: input.actor.id ?? "", policy })) {
    throw new Error("You are not permitted to roll back actions for this category.");
  }
  const canCleanFailed = row.state === "failed" && !!row.external_reference && Object.keys(row.external_reference).length > 0;
  if (row.state !== "succeeded" && !canCleanFailed) throw new Error("Only succeeded actions or failed actions with recorded external resources can be rolled back.");
  if (row.rollback_capability === "none") throw new Error("This action type has no rollback capability.");
  const executor = getActionExecutor(row.action_type);
  const context = contextFromRow(row);
  if (row.rollback_capability === "manual") {
    const instructions = (await executor.rollback(context, row.rollback_snapshot ?? {}, row.external_reference ?? {})).instructions ?? "Follow the manual rollback procedure in the action documentation.";
    await logActionAudit({ actionId: row.id, category: row.category, fixTitle: row.fix_title, actionType: row.action_type, eventType: input.confirmManual ? "manual_rollback_confirmed" : "manual_rollback_instructions_shown", actor: input.actor, details: { instructions } });
    if (!input.confirmManual) return { request: row, instructions, awaitingConfirmation: true };
    const rolledBack = await updateRequest(row.id, row.category, { state: transitionActionState(row.state, "rolled_back"), rolled_back_at: new Date().toISOString() }, row.state);
    return { request: rolledBack, instructions, awaitingConfirmation: false };
  }

  await logActionAudit({ actionId: row.id, category: row.category, fixTitle: row.fix_title, actionType: row.action_type, eventType: "rollback_started", actor: input.actor });
  try {
    const result = await executor.rollback(context, row.rollback_snapshot ?? {}, row.external_reference ?? {});
    const rolledBack = await updateRequest(row.id, row.category, {
      state: transitionActionState(row.state, "rolled_back"), rolled_back_at: new Date().toISOString(),
      execution_result: { ...(row.execution_result ?? {}), rollback: result.result },
    }, row.state);
    await logActionAudit({ actionId: row.id, category: row.category, fixTitle: row.fix_title, actionType: row.action_type, eventType: "rollback_succeeded", actor: input.actor, details: result.result });
    return { request: rolledBack, awaitingConfirmation: false };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await logActionAudit({ actionId: row.id, category: row.category, fixTitle: row.fix_title, actionType: row.action_type, eventType: "rollback_failed", actor: input.actor, details: { error: message } });
    throw error;
  }
}

export async function listActionRequests(category: string, fixTitle?: string): Promise<ActionRequestRow[]> {
  let query = supabase.from("action_requests").select("*").eq("category", category).order("requested_at", { ascending: false });
  if (fixTitle) query = query.eq("fix_ref", makeFixReference(category, fixTitle));
  const { data, error } = await query;
  if (error) throw new Error(`Failed to list action requests: ${error.message}`);
  return (data ?? []) as ActionRequestRow[];
}

export async function getActionRequest(category: string, actionId: string): Promise<ActionRequestRow | null> {
  const { data, error } = await supabase.from("action_requests").select("*").eq("category", category).eq("id", actionId).maybeSingle();
  if (error) throw new Error(`Failed to load action request: ${error.message}`);
  return (data as ActionRequestRow | null) ?? null;
}

export async function auditInternalAction(input: {
  category: string;
  fixTitle?: string | null;
  actionType: string;
  eventType: string;
  actor: ActionActor;
  details?: Record<string, unknown>;
}) {
  await logActionAudit(input);
}
