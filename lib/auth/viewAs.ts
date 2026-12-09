// ADM-02: "view as client". An admin picks a client on the admin Overview page and the whole
// app then shows exactly what that client sees, read-only, until they exit. It is a cookie
// that only a signed-in admin can set; every request re-checks that the underlying login is
// still an admin, so the cookie on its own gives nobody any access.

import type { AuthSession } from "./types";

export const VIEW_AS_COOKIE = "agentsq_view_as";

/** The client-shaped session an admin gets while viewing as `category`. */
export function viewAsSession(admin: AuthSession, category: string, allowedAgents: string[]): AuthSession {
  return {
    userId: admin.userId,
    email: admin.email,
    role: "client",
    category,
    clientId: category,
    allowedAgents,
    viewingAs: true,
  };
}

/** Applies the cookie, if any, to a resolved session. Only an admin can view as a client. */
export async function applyViewAs(session: AuthSession | null, cookieValue: string | undefined): Promise<AuthSession | null> {
  if (!session || session.role !== "admin" || !cookieValue) return session;
  const category = cookieValue.trim();
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(category)) return session;
  const { listClientAccounts } = await import("./provisioning");
  const account = (await listClientAccounts()).find((a) => a.category === category);
  // A client with no login yet has no agents granted: they would see an empty Agents page too.
  return viewAsSession(session, category, account?.allowedAgents ?? []);
}
