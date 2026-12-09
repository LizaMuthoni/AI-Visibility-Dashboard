// GET /api/admin/monitoring/data-quality[?closed=1] - open data quality issues
// (ADM-10) for Monitoring's Data quality tab; closed=1 adds resolved and
// dismissed ones.
// POST - runs the checks and emails the team about new issues: an admin
// ("Check now") or the daily workflow with Authorization: Bearer <CRON_SECRET>.
// PATCH - { id } dismisses an issue the team decided isn't a problem.
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, authErrorResponse, getSession } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";
import { dismissDataQualityIssue, listDataQualityIssues, runDataQualityChecks } from "@/lib/dataQualityChecks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function failure(err: unknown) {
  const auth = authErrorResponse(err);
  if (auth) return NextResponse.json(auth.body, { status: auth.status });
  return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
}

export async function GET(req: NextRequest) {
  try {
    await requireAdmin();
    const issues = await listDataQualityIssues({ includeClosed: req.nextUrl.searchParams.get("closed") === "1" });
    return NextResponse.json({ ok: true, issues });
  } catch (err) {
    return failure(err);
  }
}

export async function POST(req: NextRequest) {
  const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  const cronSecret = getEnv("CRON_SECRET");
  const isCron = !!bearer && !!cronSecret && bearer === cronSecret;
  if (!isCron) {
    const session = await getSession();
    if (!session || session.role !== "admin") {
      return NextResponse.json({ ok: false, error: "Admin access required." }, { status: 403 });
    }
  }

  const { logJobRun } = await import("@/lib/supabase");
  const trigger = isCron ? "cron" : "manual";
  try {
    const result = await runDataQualityChecks();
    await logJobRun("data-quality", trigger, "success", `Found ${result.found} issue(s), ${result.fresh.length} new${result.emailed ? ", team emailed" : ""}.`).catch(() => {});
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logJobRun("data-quality", trigger, "error", message).catch(() => {});
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const session = await requireAdmin();
    const body = await req.json().catch(() => null);
    const id = Number(body?.id);
    if (!Number.isInteger(id)) return NextResponse.json({ ok: false, error: "A valid id is required." }, { status: 400 });
    await dismissDataQualityIssue(id, session.email || session.userId);
    const { logAdminChange } = await import("@/lib/adminAuditLog");
    await logAdminChange(session, { action: "data_quality.dismissed", targetType: "data_quality_issue", target: String(id) });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return failure(err);
  }
}
