export type ActionState = "requested" | "approved" | "rejected" | "executing" | "succeeded" | "failed" | "rolled_back";
export type CheckStatus = "pass" | "warn" | "fail";
export type ActorRole = "admin" | "team" | "client" | "assistant" | "system";

export interface ActionPolicy {
  require_approval: string[];
  approver_roles: Array<"client" | "team" | "admin">;
  allow_self_approval: boolean;
  delegated_roles: Array<"team" | "admin">;
}

export interface PreExecutionCheck {
  name: string;
  status: CheckStatus;
  message: string;
}

export const DEFAULT_ACTION_POLICY: ActionPolicy = {
  require_approval: ["google_sheets_export", "airtable_export", "slack_message"],
  approver_roles: ["client"],
  allow_self_approval: false,
  delegated_roles: [],
};

const ALLOWED_TRANSITIONS: Record<ActionState, ActionState[]> = {
  requested: ["approved", "rejected"],
  approved: ["executing"],
  rejected: [],
  executing: ["succeeded", "failed"],
  succeeded: ["rolled_back"],
  failed: ["rolled_back"],
  rolled_back: [],
};

export function transitionActionState(current: ActionState, next: ActionState): ActionState {
  if (!ALLOWED_TRANSITIONS[current].includes(next)) {
    throw new Error(`Invalid action transition: ${current} -> ${next}`);
  }
  return next;
}

export function requiresApproval(
  actionType: string,
  actorRole: ActorRole,
  policy: ActionPolicy,
  _clientControlled: boolean
): boolean {
  if (actorRole === "assistant") return true;
  return policy.require_approval.includes(actionType);
}

export function canApproveRequest(input: {
  actorRole: ActorRole;
  actorCategory: string | null;
  category: string;
  requesterId: string | null;
  actorId: string;
  policy: ActionPolicy;
}): boolean {
  if (input.actorRole === "assistant" || input.actorRole === "system") return false;
  if (input.actorCategory && input.actorCategory !== input.category) return false;
  if (input.actorRole === "client" && !input.policy.approver_roles.includes("client")) return false;
  if ((input.actorRole === "team" || input.actorRole === "admin") &&
    (!input.policy.delegated_roles.includes(input.actorRole) || !input.policy.approver_roles.includes(input.actorRole))) return false;
  if (!input.policy.allow_self_approval && input.requesterId && input.requesterId === input.actorId) return false;
  return true;
}

export function evaluateRequestChecks(input: {
  category: string;
  payloadCategory?: string;
  payload: unknown;
  maxPayloadBytes?: number;
  credentialStatus: CheckStatus;
  credentialMessage: string;
  duplicateExists: boolean;
}): PreExecutionCheck[] {
  const serialized = JSON.stringify(input.payload);
  const size = new TextEncoder().encode(serialized).byteLength;
  const maxBytes = input.maxPayloadBytes ?? 1_000_000;
  return [
    {
      name: "category_scope",
      status: !input.payloadCategory || input.payloadCategory === input.category ? "pass" : "fail",
      message: !input.payloadCategory || input.payloadCategory === input.category
        ? "Target is scoped to the authorized category."
        : "Payload category does not match the authorized category.",
    },
    {
      name: "payload_format",
      status: size <= maxBytes ? "pass" : "fail",
      message: size <= maxBytes ? `Payload is valid (${size} bytes).` : `Payload exceeds ${maxBytes} bytes.`,
    },
    { name: "credential_scope", status: input.credentialStatus, message: input.credentialMessage },
    {
      name: "idempotency",
      status: input.duplicateExists ? "fail" : "pass",
      message: input.duplicateExists
        ? "An identical request is already approved, executing, or succeeded."
        : "No matching active or completed request exists.",
    },
  ];
}

export function checksBlockExecution(checks: PreExecutionCheck[]): boolean {
  return checks.some((check) => check.status === "fail");
}

export function makeIdempotencyMaterial(input: {
  category: string;
  fixRef: string | null;
  actionType: string;
  target: string;
  payload: unknown;
}): string {
  return JSON.stringify(input);
}

export function assertExecutorContract(executor: {
  validatePayload?: unknown;
  capturePreChange?: unknown;
  rollback?: unknown;
  rollbackCapability?: unknown;
}): void {
  if (typeof executor.validatePayload !== "function" || typeof executor.capturePreChange !== "function" ||
    typeof executor.rollback !== "function" || !["automatic", "manual", "none"].includes(String(executor.rollbackCapability))) {
    throw new Error("Action executors must declare payload validation, pre-change snapshot, rollback implementation, and rollback capability.");
  }
}
