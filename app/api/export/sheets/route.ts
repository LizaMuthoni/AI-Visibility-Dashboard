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
import { getIntegrationTokens } from "@/lib/supabase";
import { buildAuthorizeUrl, isProviderConfigured } from "@/lib/integrations";
import { requestAction } from "@/lib/actionService";
import { requireSession } from "@/lib/auth/session";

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

  if (!isProviderConfigured("google_sheets")) {
    return NextResponse.json({ ok: false, error: "Google Sheets export isn't configured on the server yet." }, { status: 500 });
  }
  if (!(await getIntegrationTokens(category, "google_sheets"))) {
    return NextResponse.json({ ok: false, connectUrl: buildAuthorizeUrl("google_sheets", category) });
  }
  const session = await requireSession();
  const result = await requestAction({ category, actionType: "google_sheets_export", payload: {}, actor: { id: session.userId, role: session.role, category: session.category, label: session.email } });
  if (result.pending) return NextResponse.json({ ok: true, pendingApproval: true, request: result.request }, { status: 202 });
  if (result.request.state !== "succeeded") {
    // A blocked request (failed pre-check, e.g. a duplicate or a rejected
    // credential) is a client-visible outcome, not a server error.
    const failedChecks = (result.request.pre_checks ?? []).filter((check) => check.status === "fail");
    const blocked = failedChecks.length > 0;
    return NextResponse.json(
      { ok: false, error: blocked ? failedChecks.map((check) => check.message).join(" ") : result.request.execution_result?.error ?? "Google Sheets export failed", checks: result.request.pre_checks, request: result.request },
      { status: blocked ? 422 : 502 }
    );
  }
  return NextResponse.json({ ok: true, url: result.request.external_reference?.url, spreadsheetId: result.request.external_reference?.spreadsheet_id, request: result.request });
}
