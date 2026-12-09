// The session as the middleware sees it. Kept apart from lib/auth/session.ts
// because the middleware bundles everything a module imports, even lazily,
// and session.ts reaches server-only code (next/headers, the Admin API behind
// view-as). The middleware only needs the role and category, so view-as here
// carries no agent list; pages get the full session from getSession().
import type { NextRequest } from "next/server";
import { getSupabaseAuthClient } from "./supabaseAuth";
import type { AuthSession } from "./types";
import { ACCESS_COOKIE, sessionFromUser } from "./sessionCore";
import { VIEW_AS_COOKIE, applyViewAs } from "./viewAs";

export async function getSessionFromRequest(req: NextRequest): Promise<AuthSession | null> {
  const accessToken = req.cookies.get(ACCESS_COOKIE)?.value;
  if (!accessToken) return null;
  const { data, error } = await getSupabaseAuthClient().auth.getUser(accessToken);
  if (error || !data?.user) return null;
  return applyViewAs(sessionFromUser(data.user), req.cookies.get(VIEW_AS_COOKIE)?.value);
}
