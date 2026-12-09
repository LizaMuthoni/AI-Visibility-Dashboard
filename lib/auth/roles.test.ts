import assert from "node:assert/strict";
import test from "node:test";
import { TEAM_ROLES, isTeamAuthRole, teamRoleLabel, viewerBlocked } from "./roles";

test("the roles an admin can give are admin, team and read-only", () => {
  assert.deepEqual(TEAM_ROLES.map((r) => r.id), ["admin", "team", "viewer"]);
  assert.ok(TEAM_ROLES.every((r) => r.label && r.description));
});

test("isTeamAuthRole accepts only known roles", () => {
  assert.equal(isTeamAuthRole("viewer"), true);
  assert.equal(isTeamAuthRole("admin"), true);
  assert.equal(isTeamAuthRole("client"), false);
  assert.equal(isTeamAuthRole(undefined), false);
  assert.equal(isTeamAuthRole("superuser"), false);
});

test("teamRoleLabel shows Read-only for viewer", () => {
  assert.equal(teamRoleLabel("viewer"), "Read-only");
  assert.equal(teamRoleLabel("unknown"), "unknown");
});

test("a read-only login can read but not change anything", () => {
  assert.equal(viewerBlocked("GET", "/overview"), false);
  assert.equal(viewerBlocked("GET", "/api/refresh"), false);
  assert.equal(viewerBlocked("HEAD", "/overview"), false);
  for (const method of ["POST", "PUT", "PATCH", "DELETE", "post"]) {
    assert.equal(viewerBlocked(method, "/api/actions/12/decision"), true, method);
  }
  assert.equal(viewerBlocked("POST", "/api/refresh"), true);
  assert.equal(viewerBlocked("PATCH", "/api/admin/team/abc"), true);
});

test("a read-only login can still sign out", () => {
  assert.equal(viewerBlocked("POST", "/api/auth/logout"), false);
  assert.equal(viewerBlocked("POST", "/api/view-as/exit"), false);
});

test("GET routes that start or finish a connection are blocked", () => {
  assert.equal(viewerBlocked("GET", "/api/integrations/github/connect"), true);
  assert.equal(viewerBlocked("GET", "/api/integrations/github/callback"), true);
  assert.equal(viewerBlocked("GET", "/api/integrations"), false);
});
