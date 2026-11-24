// GET /api/fixes/attempts?category=&fixTitle=|fixId= - every route attempt on a
// fix (route, owner, how far it got, what it produced), newest first. Switching
// route keeps the earlier attempts here as "superseded".
import { NextRequest, NextResponse } from "next/server";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";
import { listRouteAttempts } from "@/lib/supabase";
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
