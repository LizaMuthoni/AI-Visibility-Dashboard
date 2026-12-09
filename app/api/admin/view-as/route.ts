// POST /api/admin/view-as { category } - start viewing the app as that client (admin only).
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, authErrorResponse } from "@/lib/auth/session";
import { VIEW_AS_COOKIE } from "@/lib/auth/viewAs";
import { listCategories } from "@/lib/metrics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    await requireAdmin();
    const body = await req.json().catch(() => null);
    const category = typeof body?.category === "string" ? body.category.trim() : "";
    const known = (await listCategories()).some((c) => c.slug === category);
    if (!known) return NextResponse.json({ ok: false, error: "Unknown client." }, { status: 400 });
    const res = NextResponse.json({ ok: true, category });
    // Session cookie: ends when the browser closes, so nobody is left in client view by accident.
    res.cookies.set(VIEW_AS_COOKIE, category, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/" });
    return res;
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return NextResponse.json(auth.body, { status: auth.status });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
