// GET /api/context-manager/sheets?category=X - the harness's "Sheets"
// section: a clickable log of every "Export to Google Sheets" click for
// this category (see lib/reportExport.ts's exportReportToGoogleSheets).
import { NextRequest, NextResponse } from "next/server";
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
    return NextResponse.json({ ok: true, sheets: [] });
  }

  try {
    const { listSheetExports } = await import("@/lib/supabase");
    const sheets = await listSheetExports(category);
    return NextResponse.json({ ok: true, sheets });
  } catch {
    return NextResponse.json({ ok: true, sheets: [] });
  }
}
