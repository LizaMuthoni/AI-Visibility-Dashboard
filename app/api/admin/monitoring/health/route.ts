// GET /api/admin/monitoring/health[?days=7] - one row per client for
// Monitoring's Health tab (IMP-11): last successful refresh, last test run,
// failed runs since then, pending approvals and open activation requests.
// days sets how long without a successful refresh counts as stale.
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, authErrorResponse } from "@/lib/auth/session";
import { DEFAULT_STALE_DAYS, STALE_DAY_CHOICES } from "@/lib/clientHealth";
import { loadClientHealth } from "@/lib/clientHealthServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    await requireAdmin();
    const asked = Number(req.nextUrl.searchParams.get("days"));
    const staleDays = (STALE_DAY_CHOICES as readonly number[]).includes(asked) ? asked : DEFAULT_STALE_DAYS;
    const clients = await loadClientHealth(staleDays);
    return NextResponse.json({ ok: true, staleDays, clients });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return NextResponse.json(auth.body, { status: auth.status });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
