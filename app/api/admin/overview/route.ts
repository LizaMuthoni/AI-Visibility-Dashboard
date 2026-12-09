// GET /api/admin/overview - one payload for the admin Overview page: the all-clients table,
// the fix pipeline, activation workload, estimated spend and per-client results.
import { NextResponse } from "next/server";
import { requireAdmin, authErrorResponse } from "@/lib/auth/session";
import { loadAdminOverview } from "@/lib/adminOverview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAdmin();
    const overview = await loadAdminOverview();
    return NextResponse.json({ ok: true, ...overview });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return NextResponse.json(auth.body, { status: auth.status });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
