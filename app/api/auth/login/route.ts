// POST /api/auth/login - the only place credentials are checked. Accepts
// either a client ID (looked up via a deterministic synthetic email) or a
// real email address (the admin path), verifies the password against
// Supabase Auth, and sets httpOnly session cookies on success.
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAuthClient } from "@/lib/auth/supabaseAuth";
import { sessionFromUser, setSessionCookies } from "@/lib/auth/session";
import { clientIdToEmail, getClientStatus } from "@/lib/auth/provisioning";
import { logAuthEvent } from "@/lib/auth/auditLog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const identifier = typeof body?.identifier === "string" ? body.identifier.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";

  if (!identifier || !password) {
    return NextResponse.json({ ok: false, error: "Enter your username and password." }, { status: 400 });
  }

  const email = identifier.includes("@") ? identifier : clientIdToEmail(identifier);

  const { data, error } = await getSupabaseAuthClient().auth.signInWithPassword({ email, password });
  if (error || !data?.session || !data.user) {
    return NextResponse.json({ ok: false, error: "Incorrect username or password." }, { status: 401 });
  }

  const session = sessionFromUser(data.user);
  if (!session) {
    return NextResponse.json({ ok: false, error: "This account isn't set up correctly. Contact your admin." }, { status: 403 });
  }

  if (session.role === "client" && session.category) {
    const status = await getClientStatus(session.category);
    if (status === "suspended" || status === "canceled") {
      return NextResponse.json(
        { ok: false, error: "This account is no longer active. Contact your admin." },
        { status: 403 }
      );
    }
  }

  if (session.role === "team" || session.role === "admin" || session.role === "viewer") {
    const { getTeamStatusByAuthUserId } = await import("@/lib/auth/team");
    const status = await getTeamStatusByAuthUserId(session.userId);
    if (status === "suspended") {
      return NextResponse.json(
        { ok: false, error: "This account is no longer active. Contact another admin." },
        { status: 403 }
      );
    }
  }

  const res = NextResponse.json({ ok: true, role: session.role, category: session.category });
  setSessionCookies(res, data.session.access_token, data.session.refresh_token, data.session.expires_in ?? 3600);
  await logAuthEvent("login", session, {
    ip: req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for"),
    userAgent: req.headers.get("user-agent"),
  });
  return res;
}
