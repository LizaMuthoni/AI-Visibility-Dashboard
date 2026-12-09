// IMP-03: who may open what, decided on the server for every request, not just by hiding menu
// items. middleware.ts calls accessDecision() once per request; the table below is the single
// place to change. Per-route checks in the handlers stay as a second lock.
//
//   admin  - admin logins only (the Admin pages and /api/admin)
//   staff  - admin, team and read-only logins; never a client, and never an admin viewing as one
//   (none) - any signed-in login; clients are still held to their own category elsewhere

import { viewerBlocked } from "./auth/roles";
import type { AuthRole } from "./auth/types";

export type RequiredAccess = "admin" | "staff";

const ADMIN_PREFIXES = ["/admin", "/api/admin"];
/** Pages and APIs that are never a client's. /approvals isn't here: whether a client
 *  sees it is their Approvals feature switch (ADM-05), checked on the page itself. */
const STAFF_PREFIXES = ["/activation", "/api/activation"];

function under(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(prefix + "/");
}

export function requiredAccess(pathname: string): RequiredAccess | null {
  if (ADMIN_PREFIXES.some((p) => under(pathname, p))) return "admin";
  if (STAFF_PREFIXES.some((p) => under(pathname, p))) return "staff";
  return null;
}

export function roleMeets(role: AuthRole, needs: RequiredAccess): boolean {
  if (needs === "admin") return role === "admin";
  return role === "admin" || role === "team" || role === "viewer";
}

export type AccessDecision = "allow" | "forbidden" | "read-only";

/** `viewingAs` is true while an admin is viewing the app as a client (lib/auth/viewAs.ts). */
export function accessDecision(session: { role: AuthRole; viewingAs?: boolean }, method: string, pathname: string): AccessDecision {
  if ((session.role === "viewer" || session.viewingAs) && viewerBlocked(method, pathname)) return "read-only";
  const needs = requiredAccess(pathname);
  if (needs && !roleMeets(session.role, needs)) return "forbidden";
  return "allow";
}
