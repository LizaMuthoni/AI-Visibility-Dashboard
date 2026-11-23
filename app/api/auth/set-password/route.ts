// POST /api/auth/set-password - redeems the one-time link from the invite
// email (J-07). Body: { token_hash, password, confirm }. The token is
// verified with Supabase Auth (it works once and expires), the password is
// set on that login, and the client is signed straight in. Setting the
// password ends the session the link opened, so the sign-in uses the new
// password to get a fresh one.
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAuthClient } from "@/lib/auth/supabaseAuth";
import { sessionFromUser, setSessionCookies } from "@/lib/auth/session";
import { logAuthEvent } from "@/lib/auth/auditLog";
import { passwordProblem } from "@/lib/accessRequests";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EXPIRED = "This link has expired or was already used. Reply to your invite email and we'll send a new one.";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const tokenHash = typeof body?.token_hash === "string" ? body.token_hash : "";
  const password = typeof body?.password === "string" ? body.password : "";
  const confirm = typeof body?.confirm === "string" ? body.confirm : "";

  if (!tokenHash) return NextResponse.json({ ok: false, error: EXPIRED }, { status: 400 });
  const problem = passwordProblem(password, confirm);
  if (problem) return NextResponse.json({ ok: false, error: problem }, { status: 400 });

  const auth = getSupabaseAuthClient();
  const { data, error } = await auth.auth.verifyOtp({ type: "recovery", token_hash: tokenHash });
  if (error || !data?.user?.email) {
    return NextResponse.json({ ok: false, error: EXPIRED }, { status: 400 });
  }

  const session = sessionFromUser(data.user);
  if (!session || session.role !== "client") {
    // Invites are for client logins only; staff reset passwords another way.
    return NextResponse.json({ ok: false, error: "This link can't be used to set this account's password." }, { status: 403 });
  }

  const { getClientStatus } = await import("@/lib/auth/provisioning");
  const status = session.category ? await getClientStatus(session.category) : null;
  if (status === "suspended" || status === "canceled") {
    return NextResponse.json({ ok: false, error: "This account is no longer active. Contact your admin." }, { status: 403 });
  }

  const { supabase } = await import("@/lib/supabase");
  const { error: updateError } = await supabase.auth.admin.updateUserById(data.user.id, { password });
  if (updateError) {
    return NextResponse.json({ ok: false, error: "Couldn't save the password. Please try the link again." }, { status: 500 });
  }

  const { data: signedIn } = await auth.auth.signInWithPassword({ email: data.user.email, password });
  const res = NextResponse.json({ ok: true, category: session.category, signedIn: !!signedIn?.session });
  if (!signedIn?.session) return res; // the password is saved; the page sends them to sign in
  setSessionCookies(res, signedIn.session.access_token, signedIn.session.refresh_token, signedIn.session.expires_in ?? 3600);
  await logAuthEvent("login", session, {
    ip: req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for"),
    userAgent: req.headers.get("user-agent"),
  });
  return res;
}
