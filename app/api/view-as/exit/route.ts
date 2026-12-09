// POST /api/view-as/exit - stop viewing as a client. Needs only a signed-in session (the admin's
// own login sits underneath the client view), and clears the cookie, so it is safe for anyone.
import { NextResponse } from "next/server";
import { VIEW_AS_COOKIE } from "@/lib/auth/viewAs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(VIEW_AS_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
  return res;
}
