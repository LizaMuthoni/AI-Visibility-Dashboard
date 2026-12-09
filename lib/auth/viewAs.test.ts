import assert from "node:assert/strict";
import test from "node:test";
import { applyViewAs, viewAsSession } from "./viewAs";
import type { AuthSession } from "./types";

const admin: AuthSession = { userId: "u1", email: "a@x.co", role: "admin", category: null, clientId: null, allowedAgents: null };

test("viewing as a client gives a client-shaped session marked viewingAs", () => {
  const s = viewAsSession(admin, "acme", ["codex-cli"]);
  assert.equal(s.role, "client");
  assert.equal(s.category, "acme");
  assert.deepEqual(s.allowedAgents, ["codex-cli"]);
  assert.equal(s.viewingAs, true);
  assert.equal(s.userId, "u1");
});

test("no cookie, or not an admin, leaves the session alone", async () => {
  assert.equal(await applyViewAs(admin, undefined), admin);
  assert.equal(await applyViewAs(null, "acme"), null);
  const team: AuthSession = { ...admin, role: "team" };
  assert.equal(await applyViewAs(team, "acme"), team);
});

test("a cookie that is not a plain slug is ignored", async () => {
  assert.equal(await applyViewAs(admin, "../etc"), admin);
  assert.equal(await applyViewAs(admin, "A B"), admin);
});

test("the server passes the client's agents in; the middleware's view-as carries none", async () => {
  const lookups: string[] = [];
  const full = await applyViewAs(admin, "acme", async (category) => {
    lookups.push(category);
    return ["codex-cli"];
  });
  assert.deepEqual(full?.allowedAgents, ["codex-cli"]);
  assert.deepEqual(lookups, ["acme"]);
  const lite = await applyViewAs(admin, "acme");
  assert.equal(lite?.role, "client");
  assert.equal(lite?.category, "acme");
  assert.equal(lite?.viewingAs, true);
  assert.deepEqual(lite?.allowedAgents, []);
});
