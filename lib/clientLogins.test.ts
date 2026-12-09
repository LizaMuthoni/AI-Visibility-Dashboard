import assert from "node:assert/strict";
import test from "node:test";
import { invitesByCategory, loginActions, loginState, type LoginInput } from "./clientLogins";

const invited: LoginInput = { provisioned: true, status: "active", lastSignInAt: null, invite: { email: "jane@acme.com", invitedAt: "2026-12-02T10:00:00Z" } };

test("a login is invited until someone signs in with it", () => {
  assert.equal(loginState(invited), "invited");
  assert.deepEqual(loginActions(invited), ["resend_invite", "cancel_invite"]);

  const used = { ...invited, lastSignInAt: "2026-12-03T10:00:00Z" };
  assert.equal(loginState(used), "active");
  assert.deepEqual(loginActions(used), ["send_reset_link"]);
});

test("a login made with a typed password and never used can get a reset link, not an invite", () => {
  const typed: LoginInput = { provisioned: true, status: "active", lastSignInAt: null, invite: null };
  assert.equal(loginState(typed), "never_used");
  assert.deepEqual(loginActions(typed), ["send_reset_link"]);
});

test("suspended, cancelled and missing logins offer no links", () => {
  assert.equal(loginState({ ...invited, status: "suspended" }), "suspended");
  assert.deepEqual(loginActions({ ...invited, status: "suspended" }), []);
  assert.equal(loginState({ ...invited, status: "canceled" }), "canceled");
  assert.deepEqual(loginActions({ ...invited, status: "canceled" }), []);
  assert.equal(loginState({ ...invited, provisioned: false }), "not_set_up");
  assert.deepEqual(loginActions({ ...invited, provisioned: false }), []);
});

test("each category's invite is its latest invited request", () => {
  const map = invitesByCategory([
    { id: 1, status: "invited", category: "acme", created_at: "2026-12-01T10:00:00Z" },
    { id: 2, status: "invited", category: "acme", created_at: "2026-12-05T10:00:00Z" },
    { id: 3, status: "declined", category: "beta", created_at: "2026-12-05T10:00:00Z" },
    { id: 4, status: "new", category: null, created_at: "2026-12-05T10:00:00Z" },
  ]);
  assert.equal(map.get("acme")?.id, 2);
  assert.equal(map.has("beta"), false);
});
