// GET /api/fixes/attempts?category=&fixTitle=|fixId= - every route attempt on a
// fix (route, owner, how far it got, what it produced), newest first. Switching
// route keeps the earlier attempts here as "superseded".
import { NextRequest, NextResponse } from "next/server";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";
import { listRouteAttempts, getRouteAttempt, withdrawRouteAttempt, deleteRouteAttempt } from "@/lib/supabase";
import { attemptCleanupAction } from "@/lib/fixCleanup";
import { resolveFixTitle } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  let category: string;
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  const fixTitle = await resolveFixTitle(category, {
    fixId: req.nextUrl.searchParams.get("fixId"),
    fixTitle: req.nextUrl.searchParams.get("fixTitle"),
  });
  if (!fixTitle) return NextResponse.json({ ok: false, error: "fixId or fixTitle is required" }, { status: 400 });

  try {
    return NextResponse.json({ ok: true, attempts: await listRouteAttempts(category, fixTitle) });
  } catch {
    // fix_route_attempts not migrated yet.
    return NextResponse.json({ ok: true, attempts: [], available: false });
  }
}

// DELETE /api/fixes/attempts?category=&id=N - withdraws a route attempt that is still in flight
// (it stays in the history as abandoned) or removes one that is already over. An attempt that
// produced a draft or an implementation is kept.
export async function DELETE(req: NextRequest) {
  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ ok: false, error: "id is required" }, { status: 400 });
  }
  let category: string;
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }
  try {
    const attempt = await getRouteAttempt(category, id);
    if (!attempt) return NextResponse.json({ ok: false, error: "Route attempt not found." }, { status: 404 });
    const action = attemptCleanupAction(attempt.status);
    if (!action) {
      return NextResponse.json({ ok: false, error: "This attempt produced a draft or a change, so it is kept as part of the record." }, { status: 409 });
    }
    if (action === "withdraw") await withdrawRouteAttempt(category, id);
    else await deleteRouteAttempt(category, id);
    return NextResponse.json({ ok: true, action });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
