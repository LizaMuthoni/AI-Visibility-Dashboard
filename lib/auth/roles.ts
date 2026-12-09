// The logins an admin can give a team member (Admin > Team), and the rule that keeps a
// read-only login read-only. Add a role by adding it to TEAM_ROLES and, if it should be
// restricted, to the checks below.

export type TeamAuthRole = "admin" | "team" | "viewer";

export interface TeamRoleInfo {
  id: TeamAuthRole;
  label: string;
  /** One plain sentence on what this login can do, shown in the role picker. */
  description: string;
}

export const TEAM_ROLES: TeamRoleInfo[] = [
  {
    id: "admin",
    label: "Admin",
    description: "Everything a team login can do, plus the Admin pages: clients, the team, monitoring and access requests.",
  },
  {
    id: "team",
    label: "Team",
    description: "Sees every client and agent, reviews and approves fixes and runs refreshes. Cannot open the Admin pages.",
  },
  {
    id: "viewer",
    label: "Read-only",
    description: "Sees every client and agent but cannot change anything: no approvals, runs, refreshes, connections or settings.",
  },
];

const ROLE_IDS = new Set<string>(TEAM_ROLES.map((r) => r.id));

export function isTeamAuthRole(value: unknown): value is TeamAuthRole {
  return typeof value === "string" && ROLE_IDS.has(value);
}

export function teamRoleLabel(role: string): string {
  return TEAM_ROLES.find((r) => r.id === role)?.label ?? role;
}

/** Requests a read-only login may still make: signing out, and leaving "view as client". */
const VIEWER_ALLOWED_WRITES = new Set(["/api/auth/logout", "/api/view-as/exit", "/api/usage"]);

/** GET routes that still change something (they start or finish a connection). */
const VIEWER_BLOCKED_GETS = /^\/api\/integrations\/[^/]+\/(connect|callback)$/;

/**
 * True when a read-only login must be refused. Enforced in middleware.ts so it covers every
 * route, including ones added later: anything that is not a plain read is blocked.
 */
export function viewerBlocked(method: string, pathname: string): boolean {
  const m = method.toUpperCase();
  if (m === "GET" || m === "HEAD" || m === "OPTIONS") return VIEWER_BLOCKED_GETS.test(pathname);
  return !VIEWER_ALLOWED_WRITES.has(pathname);
}
