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

/** The client to view as, if the cookie applies: only an admin, and only a plain slug. */
export function viewAsCategory(session: AuthSession | null, cookieValue: string | undefined): string | null {
  if (!session || session.role !== "admin" || !cookieValue) return null;
  const category = cookieValue.trim();
  return /^[a-z0-9][a-z0-9-]{0,63}$/.test(category) ? category : null;
}

/** Applies the cookie, if any, to a resolved session. Only an admin can view as a client.
 *  allowedAgents looks up that client's granted agents. It's passed in rather than imported
 *  here, because the middleware reads this file too and can't bundle the Node-only Admin API
 *  behind the lookup: the middleware passes none (it only needs the role and category), the
 *  server's getSession() passes the real one. */
export async function applyViewAs(
  session: AuthSession | null,
  cookieValue: string | undefined,
  allowedAgents: (category: string) => Promise<string[]> = async () => []
): Promise<AuthSession | null> {
  const category = viewAsCategory(session, cookieValue);
  if (!session || !category) return session;
  // A client with no login yet has no agents granted: they would see an empty Agents page too.
  return viewAsSession(session, category, await allowedAgents(category));
}
