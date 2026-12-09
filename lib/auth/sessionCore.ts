// What both the server session (lib/auth/session.ts) and the middleware's
// (lib/auth/requestSession.ts) need: the cookie names and turning a Supabase
// Auth user into a session. Nothing here may import server-only code, since
// the middleware bundles it.
import type { AuthRole, AuthSession } from "./types";

export const ACCESS_COOKIE = "sb_at";
export const REFRESH_COOKIE = "sb_rt";

interface SupabaseAuthUser {
  id: string;
  email?: string | null;
  app_metadata?: Record<string, unknown>;
}

export function sessionFromUser(user: SupabaseAuthUser | null | undefined): AuthSession | null {
  if (!user) return null;
  const meta = user.app_metadata ?? {};
  const role: AuthRole =
    meta.role === "admin" ? "admin" : meta.role === "team" ? "team" : meta.role === "viewer" ? "viewer" : "client";
  return {
    userId: user.id,
    email: user.email ?? "",
    role,
    category: role === "client" ? ((meta.category as string | undefined) ?? null) : null,
    clientId: role === "client" ? ((meta.client_id as string | undefined) ?? null) : null,
    allowedAgents: role === "client" ? ((meta.allowed_agents as string[] | undefined) ?? []) : null,
  };
}
