// POST /api/export/airtable - "command center" export to Airtable. Creates
// records in the client's connected Airtable base, mirroring
// /api/export/sheets but with a Personal Access Token instead of OAuth.
import { NextRequest, NextResponse } from "next/server";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";
import { getIntegrationTokens } from "@/lib/supabase";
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

  if (!(await getIntegrationTokens(category, "airtable"))) {
    return NextResponse.json({ ok: false, needsConnect: true, error: "Airtable isn't connected yet for this category." });
  }
  const session = await requireSession();
  const result = await requestAction({ category, actionType: "airtable_export", payload: {}, actor: { id: session.userId, role: session.role, category: session.category, label: session.email } });
  if (result.pending) return NextResponse.json({ ok: true, pendingApproval: true, request: result.request }, { status: 202 });
  if (result.request.state !== "succeeded") {
    // A blocked request (failed pre-check, e.g. a duplicate or a rejected
    // credential) is a client-visible outcome, not a server error.
    const failedChecks = (result.request.pre_checks ?? []).filter((check) => check.status === "fail");
    const blocked = failedChecks.length > 0;
    return NextResponse.json(
      { ok: false, error: blocked ? failedChecks.map((check) => check.message).join(" ") : result.request.execution_result?.error ?? "Airtable export failed", checks: result.request.pre_checks, request: result.request },
      { status: blocked ? 422 : 502 }
    );
  }
  return NextResponse.json({ ok: true, url: result.request.external_reference?.url, recordIds: result.request.external_reference?.record_ids, request: result.request });
}
