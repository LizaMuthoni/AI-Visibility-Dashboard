import assert from "node:assert/strict";
import test from "node:test";
import { describeChange, matchesFilters, redact, type AdminAuditEvent } from "./adminAudit";

test("passwords, tokens and keys never reach the log", () => {
  assert.deepEqual(redact({ status: "active", password: "x", accessToken: "y", api_key: "z", clientSecret: "s" }), { status: "active" });
  assert.equal(redact({ password: "x" }), null);
  assert.equal(redact(undefined), null);
});

test("each changed field reads before → after", () => {
  assert.deepEqual(describeChange({ status: "active", allowedAgents: ["codex-cli"] }, { status: "suspended", allowedAgents: ["codex-cli", "gemini-cli"] }), [
    "status: active → suspended",
    "allowedAgents: codex-cli → codex-cli, gemini-cli",
  ]);
  assert.deepEqual(describeChange({ status: "active" }, { status: "active" }), []);
  assert.deepEqual(describeChange(null, { category: "acme" }), ["category: acme"]);
  assert.deepEqual(describeChange({ role: "team" }, null), ["role: team → none"]);
});

const event = (over: Partial<AdminAuditEvent>): AdminAuditEvent => ({
  id: 1,
  actor_id: "u1",
  actor_email: "liza@agentsq.co",
  action: "client_login.status_changed",
  target_type: "client_login",
  target: "acme",
  category: "acme",
  before: null,
  after: null,
  note: null,
  occurred_at: "2026-12-09T10:00:00Z",
  ...over,
});

test("filters by admin, client and type (an action or its group)", () => {
  const e = event({});
  assert.ok(matchesFilters(e, {}));
  assert.ok(matchesFilters(e, { actor: "liza@agentsq.co", category: "acme", type: "client_login" }));
  assert.ok(matchesFilters(e, { type: "client_login.status_changed" }));
  assert.ok(!matchesFilters(e, { type: "client" }));
  assert.ok(!matchesFilters(e, { actor: "josh@agentsq.co" }));
  assert.ok(!matchesFilters(e, { category: "beta" }));
});
