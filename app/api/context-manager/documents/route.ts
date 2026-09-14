// GET /api/context-manager/documents?category=X - the harness's "Documents"
// section. Only shows sources that have actually been surfaced by a past
// chat answer for this category (empty until then), not the category's
// full source list.
import { NextRequest, NextResponse } from "next/server";
import { getSourceDomainsForSessions } from "@/lib/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const category = req.nextUrl.searchParams.get("category");
  if (!category) {
    return NextResponse.json({ ok: false, error: "category is required" }, { status: 400 });
  }
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json({ ok: true, documents: [] });
  }

  try {
    const { listChatSourcedSessions } = await import("@/lib/supabase");
    const sourcedSessions = await listChatSourcedSessions(category);
    const documents = getSourceDomainsForSessions(sourcedSessions.map((s) => s.session_id));
    return NextResponse.json({ ok: true, documents });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
