// GET /api/context-manager/documents?category=X - the harness's "Documents"
// section. Only shows sources that have actually been surfaced by a past
// chat answer for this category (empty until then), not the category's
// full source list.
import { NextRequest, NextResponse } from "next/server";
import { getSourceDomainsForSessions } from "@/lib/queries";
import { getEnv } from "@/lib/env";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  let category: string;
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }
  if (!getEnv("SUPABASE_URL") || !getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
    return NextResponse.json({ ok: true, documents: [] });
  }

  try {
    const { listChatSourcedSessions } = await import("@/lib/supabase");
    const sourcedSessions = await listChatSourcedSessions(category);
    const documents = await getSourceDomainsForSessions(sourcedSessions.map((s) => s.session_id));
    return NextResponse.json({ ok: true, documents });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
