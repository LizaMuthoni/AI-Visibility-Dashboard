// POST /api/export/airtable - "command center" export to Airtable. Creates
// records in the client's connected Airtable base, mirroring
// /api/export/sheets but with a Personal Access Token instead of OAuth.
import { NextRequest, NextResponse } from "next/server";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";
import { exportReportToAirtable } from "@/lib/reportExport";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);

  let category: string;
  try {
    category = await requireCategory(typeof body?.category === "string" ? body.category : null);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  const result = await exportReportToAirtable(category);
  return NextResponse.json(result, { status: result.ok ? 200 : result.needsConnect ? 200 : 500 });
}
