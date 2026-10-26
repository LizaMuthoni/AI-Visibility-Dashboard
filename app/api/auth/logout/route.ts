// POST /api/auth/logout - clears the session cookies. The access token's
// claim (if somehow replayed) is short-lived regardless; there's no
// server-side session store to invalidate since the anon client never
// persists one (see lib/auth/supabaseAuth.ts).
import { NextResponse } from "next/server";
import { clearSessionCookies } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function POST() {
  const res = NextResponse.json({ ok: true });
  clearSessionCookies(res);
  return res;
}
