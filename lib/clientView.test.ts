import assert from "node:assert/strict";
import test from "node:test";
import { refreshFailedMessage } from "./githubDispatch";
import { tokensVisibleTo } from "./integrations";
import { availableGroups, pickGroup } from "./agentGroup";
import type { AuthSession } from "./auth/types";

const RAW_404 = 'GitHub API returned 404: {"message":"Not Found","status":"404"}';

test("a failed refresh shows clients a plain message and staff the reason", () => {
  const client = refreshFailedMessage(RAW_404, "client");
  assert.equal(client, "Couldn't start a refresh right now. Please try again later.");
  assert.ok(!client.includes("GitHub"));

  const staff = refreshFailedMessage(RAW_404, "admin");
  assert.match(staff, /GitHub refused the request \(404\)/);
  assert.match(staff, /GH_REPO/);
  assert.ok(!staff.includes("{"), "no raw JSON");

  assert.equal(refreshFailedMessage("GH_REPO is not configured on the server.", "team"), "Couldn't start the refresh: GH_REPO is not configured on the server.");
});

test("a client sees only the tokens they generated", () => {
  const tokens = [
    { id: "t1", provider: "mcp", created_by: "client-user" },
    { id: "t2", provider: "mcp", created_by: "staff-user" },
    { id: "t3", provider: "vscode", created_by: null },
  ];
  assert.deepEqual(tokensVisibleTo(tokens, { role: "client", userId: "client-user" }), [{ id: "t1", provider: "mcp" }]);
  assert.deepEqual(tokensVisibleTo(tokens, { role: "admin", userId: "staff-user" }).map((t) => t.id), ["t1", "t2", "t3"]);
});

test("AI models are off for everyone by default, admins included, and on only when switched on", () => {
  const admin = { role: "admin" } as AuthSession;
  assert.deepEqual(availableGroups(admin), ["coding-agent"]);
  assert.equal(pickGroup("model", admin), "coding-agent");
  assert.deepEqual(availableGroups(admin, true), ["coding-agent", "model"]);
  assert.equal(pickGroup("model", admin, true), "model");
  assert.deepEqual(availableGroups(admin, false), ["coding-agent"]);
  assert.equal(pickGroup("model", admin, false), "coding-agent");
});
