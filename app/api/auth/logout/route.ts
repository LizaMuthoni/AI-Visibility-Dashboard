// POST /api/auth/logout - clears the session cookies. The access token's
// claim (if somehow replayed) is short-lived regardless; there's no
// server-side session store to invalidate since the anon client never
// persists one (see lib/auth/supabaseAuth.ts).
import { NextRequest, NextResponse } from "next/server";
import { clearSessionCookies, getSessionFromRequest } from "@/lib/auth/session";
import { logAuthEvent } from "@/lib/auth/auditLog";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const session = await getSessionFromRequest(req);
  const res = NextResponse.json({ ok: true });
  clearSessionCookies(res);
  if (session) {
    await logAuthEvent("logout", session, {
      ip: req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for"),
      userAgent: req.headers.get("user-agent"),
    });
  }
  return res;
}
