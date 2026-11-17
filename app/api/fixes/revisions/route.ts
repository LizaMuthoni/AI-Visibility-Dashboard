// GET /api/fixes/revisions?category=&fixTitle= - earlier versions of a fix's
// content, preserved when an ingest changed it (fix_revisions), newest first.
import { NextRequest, NextResponse } from "next/server";
import { listFixRevisions } from "@/lib/supabase";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const fixTitle = req.nextUrl.searchParams.get("fixTitle")?.trim() ?? "";
  if (!fixTitle) {
    return NextResponse.json({ ok: false, error: "fixTitle is required" }, { status: 400 });
  }

  let category: string;
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  try {
    return NextResponse.json({ ok: true, revisions: await listFixRevisions(category, fixTitle) });
  } catch {
    // fix_revisions not migrated yet.
    return NextResponse.json({ ok: true, revisions: [] });
  }
}
