// GET /api/admin/monitoring/jobs - recent scheduled/background job runs
// (currently just the daily visibility-alerts cron) for the admin
// Monitoring page's Jobs tab, so admins can see pass/fail history instead
// of guessing whether the cron actually fired.
import { NextResponse } from "next/server";
import { requireAdmin, authErrorResponse } from "@/lib/auth/session";
import { getRecentJobRuns } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAdmin();
    const runs = await getRecentJobRuns("visibility-alerts", 20);
    return NextResponse.json({ ok: true, runs });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return NextResponse.json(auth.body, { status: auth.status });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
