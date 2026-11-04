export type AuthRole = "admin" | "team" | "client";

export interface AuthSession {
  userId: string;
  email: string;
  role: AuthRole;
  /** Null for admin/team; the exact category slug a client is locked to. */
  category: string | null;
  /** Null for admin/team; by design the same value as `category` for a client. */
  clientId: string | null;
  /** Null for admin/team (unrestricted); the specific agent ids a client can see
   *  on the Agents page/analytics, set by the admin (empty until granted). */
  allowedAgents: string[] | null;
}
