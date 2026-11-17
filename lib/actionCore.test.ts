import assert from "node:assert/strict";
import test from "node:test";
import {
  canApproveRequest,
  canRejectRequest,
  assertExecutorContract,
  checksBlockExecution,
  DEFAULT_ACTION_POLICY,
  evaluateRequestChecks,
  requiresApproval,
  transitionActionState,
} from "./actionCore";
import { decryptSecret, encryptSecret, hashIssuedToken, isEncryptedSecret } from "./secretCrypto";

const clientPolicy = { ...DEFAULT_ACTION_POLICY, require_approval: [...DEFAULT_ACTION_POLICY.require_approval] };

test("client-controlled actions and assistant requests always require approval", () => {
  assert.equal(requiresApproval("airtable_export", "client", clientPolicy, true), true);
  assert.equal(requiresApproval("internal_action", "assistant", clientPolicy, false), true);
  assert.equal(requiresApproval("internal_action", "client", clientPolicy, false), false);
  assert.equal(requiresApproval("airtable_export", "client", { ...clientPolicy, require_approval: [] }, true), false);
});

test("approvals are category scoped, role scoped, and not self-approved by default", () => {
  const request = { actorRole: "client" as const, actorCategory: "alpha", category: "alpha", requesterId: "u1", actorId: "u2", policy: clientPolicy };
  assert.equal(canApproveRequest(request), true);
  assert.equal(canApproveRequest({ ...request, actorCategory: "beta" }), false);
  assert.equal(canApproveRequest({ ...request, actorId: "u1" }), false);
  assert.equal(canApproveRequest({ ...request, actorRole: "team" }), false);
  assert.equal(canApproveRequest({ ...request, policy: { ...clientPolicy, approver_roles: ["client", "team"], delegated_roles: ["team"] }, actorRole: "team" }), true);
});

test("action states only allow the specified forward transitions", () => {
  assert.equal(transitionActionState("requested", "approved"), "approved");
  assert.throws(() => transitionActionState("requested", "executing"), /Invalid action transition/);
  assert.throws(() => transitionActionState("rejected", "approved"), /Invalid action transition/);
  assert.equal(transitionActionState("failed", "rolled_back"), "rolled_back");
});

test("executor registration requires pre-change snapshot, payload validation, and rollback declaration", () => {
  assert.doesNotThrow(() => assertExecutorContract({ validatePayload() {}, capturePreChange() {}, rollback() {}, rollbackCapability: "automatic" }));
  assert.throws(() => assertExecutorContract({ rollbackCapability: "automatic" }), /must declare/);
});

test("pre-execution checks block category, size, credential, and idempotency failures", () => {
  const checks = evaluateRequestChecks({
    category: "alpha",
    payloadCategory: "beta",
    payload: { text: "large" },
    maxPayloadBytes: 2,
    credentialStatus: "fail",
    credentialMessage: "Credential missing",
    duplicateExists: true,
  });
  assert.equal(checks.length, 4);
  assert.equal(checksBlockExecution(checks), true);
  assert.equal(checksBlockExecution(evaluateRequestChecks({
    category: "alpha", payload: {}, credentialStatus: "warn", credentialMessage: "Scope not verified", duplicateExists: false,
  })), false);
});

test("AES-GCM secret encryption round-trips and rejects the wrong key", async () => {
  const encrypted = await encryptSecret("provider-token", "test-key");
  assert.equal(isEncryptedSecret(encrypted), true);
  assert.equal(await decryptSecret(encrypted, "test-key"), "provider-token");
  await assert.rejects(() => decryptSecret(encrypted, "wrong-key"));
  assert.equal(await encryptSecret("legacy-token", null), "legacy-token");
  assert.equal(await decryptSecret("legacy-plaintext", null), "legacy-plaintext");
});

test("issued-token hashing is deterministic and one-way shaped", async () => {
  const first = await hashIssuedToken("asq_secret");
  assert.equal(first, await hashIssuedToken("asq_secret"));
  assert.notEqual(first, "asq_secret");
  assert.equal(first.length, 64);
});

test("rejection is open to admin/team and same-category clients, never to assistants or other categories", () => {
  const base = { category: "cloudinary" };
  assert.equal(canRejectRequest({ ...base, actorRole: "admin", actorCategory: null }), true);
  assert.equal(canRejectRequest({ ...base, actorRole: "team", actorCategory: null }), true);
  assert.equal(canRejectRequest({ ...base, actorRole: "client", actorCategory: "cloudinary" }), true);
  assert.equal(canRejectRequest({ ...base, actorRole: "client", actorCategory: "canva" }), false);
  assert.equal(canRejectRequest({ ...base, actorRole: "assistant", actorCategory: "cloudinary" }), false);
  assert.equal(canRejectRequest({ ...base, actorRole: "system", actorCategory: "cloudinary" }), false);
});
