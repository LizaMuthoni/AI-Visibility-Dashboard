// "viewer" is a read-only team login: sees what a team login sees, changes nothing (lib/auth/roles.ts).
export type AuthRole = "admin" | "team" | "viewer" | "client";

export interface AuthSession {
  userId: string;
  email: string;
  role: AuthRole;
  /** Null for admin/team/viewer; the exact category slug a client is locked to. */
  category: string | null;
  /** Null for admin/team/viewer; by design the same value as `category` for a client. */
  clientId: string | null;
  /** Null for admin/team/viewer (unrestricted); the specific agent ids a client can see
   *  on the Agents page/analytics, set by the admin (empty until granted). */
  allowedAgents: string[] | null;
  /** True while an admin is viewing the app as a client (read-only). See lib/auth/viewAs.ts. */
  viewingAs?: boolean;
}
