// POST /api/export/sheets - "command center" export to Google Sheets
// (client feedback item 2: "connect to Google Sheets ... so people can see
// more detail"). Creates a new spreadsheet in the client's connected Google
// account and fills it with the same report as /api/export/report.
//
// Requires GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET to be set (see
// lib/integrations.ts's "google_sheets" provider) and the client to have
// connected their Google account via /api/integrations/google_sheets -
// until then this returns a connectUrl so the UI can send them to connect.
import { NextRequest, NextResponse } from "next/server";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";
import { exportReportToGoogleSheets } from "@/lib/reportExport";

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

  const result = await exportReportToGoogleSheets(category);
  if (!result.ok) {
    return NextResponse.json(result, { status: result.connectUrl ? 200 : 500 });
  }
  return NextResponse.json(result);
}
