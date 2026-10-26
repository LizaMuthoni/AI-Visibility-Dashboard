export type AuthRole = "admin" | "client";

export interface AuthSession {
  userId: string;
  email: string;
  role: AuthRole;
  /** Null for admin; the exact category slug a client is locked to. */
  category: string | null;
  /** Null for admin; by design the same value as `category` for a client. */
  clientId: string | null;
  /** Null for admin (unrestricted); the specific agent ids a client can see
   *  on the Agents page/analytics, set by the admin (empty until granted). */
  allowedAgents: string[] | null;
}
