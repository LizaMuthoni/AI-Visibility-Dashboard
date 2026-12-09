import assert from "node:assert/strict";
import test from "node:test";
import { accessDecision, requiredAccess } from "./routeAccess";
import type { AuthRole } from "./auth/types";

// IMP-03 / IMP-04: every role against the routes that matter, using the same function the
// middleware calls on every request. If someone adds a route and forgets to lock it, add it to
// lib/routeAccess.ts and to the table here.

type Case = { method: string; path: string; expect: Record<"admin" | "team" | "viewer" | "client" | "adminViewingAsClient", "allow" | "forbidden" | "read-only"> };

const ALLOW_ALL = { admin: "allow", team: "allow", viewer: "allow", client: "allow", adminViewingAsClient: "allow" } as const;

const CASES: Case[] = [
  { method: "GET", path: "/overview", expect: ALLOW_ALL },
  { method: "GET", path: "/fixes", expect: ALLOW_ALL },
  { method: "GET", path: "/admin/clients", expect: { admin: "allow", team: "forbidden", viewer: "forbidden", client: "forbidden", adminViewingAsClient: "forbidden" } },
  { method: "GET", path: "/admin/overview", expect: { admin: "allow", team: "forbidden", viewer: "forbidden", client: "forbidden", adminViewingAsClient: "forbidden" } },
  { method: "GET", path: "/api/admin/team", expect: { admin: "allow", team: "forbidden", viewer: "forbidden", client: "forbidden", adminViewingAsClient: "forbidden" } },
  { method: "POST", path: "/api/admin/view-as", expect: { admin: "allow", team: "forbidden", viewer: "read-only", client: "forbidden", adminViewingAsClient: "read-only" } },
  { method: "GET", path: "/activation", expect: { admin: "allow", team: "allow", viewer: "allow", client: "forbidden", adminViewingAsClient: "forbidden" } },
  { method: "GET", path: "/approvals", expect: { admin: "allow", team: "allow", viewer: "allow", client: "forbidden", adminViewingAsClient: "forbidden" } },
  { method: "GET", path: "/api/activation/queue", expect: { admin: "allow", team: "allow", viewer: "allow", client: "forbidden", adminViewingAsClient: "forbidden" } },
  { method: "POST", path: "/api/refresh", expect: { admin: "allow", team: "allow", viewer: "read-only", client: "allow", adminViewingAsClient: "read-only" } },
  { method: "PATCH", path: "/api/fixes/status", expect: { admin: "allow", team: "allow", viewer: "read-only", client: "allow", adminViewingAsClient: "read-only" } },
  { method: "POST", path: "/api/auth/logout", expect: ALLOW_ALL },
  { method: "POST", path: "/api/usage", expect: { admin: "allow", team: "allow", viewer: "allow", client: "allow", adminViewingAsClient: "allow" } },
  { method: "POST", path: "/api/view-as/exit", expect: ALLOW_ALL },
];

function sessionFor(who: keyof Case["expect"]): { role: AuthRole; viewingAs?: boolean } {
  return who === "adminViewingAsClient" ? { role: "client", viewingAs: true } : { role: who };
}

for (const c of CASES) {
  test(`${c.method} ${c.path}`, () => {
    for (const who of Object.keys(c.expect) as (keyof Case["expect"])[]) {
      assert.equal(accessDecision(sessionFor(who), c.method, c.path), c.expect[who], `${who} on ${c.method} ${c.path}`);
    }
  });
}

test("prefix matching does not catch look-alike paths", () => {
  assert.equal(requiredAccess("/administrator"), null);
  assert.equal(requiredAccess("/approvals-help"), null);
  assert.equal(requiredAccess("/admin"), "admin");
  assert.equal(requiredAccess("/api/admin/clients/acme"), "admin");
});
