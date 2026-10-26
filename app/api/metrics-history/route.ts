// GET /api/metrics-history?category=X - append-only visibility snapshots
// for the Overview/Analytics trend chart.
import { NextRequest, NextResponse } from "next/server";
import { getMetricsSnapshots } from "@/lib/supabase";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  let category: string;
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }
  try {
    const snapshots = await getMetricsSnapshots(category);
    return NextResponse.json({ ok: true, snapshots });
  } catch (err) {
    // Most likely metrics_snapshots doesn't exist yet (migration not
    // applied) - degrade to "no history" instead of a 500.
    console.warn("Failed to load metrics snapshots:", err instanceof Error ? err.message : err);
    return NextResponse.json({ ok: true, snapshots: [] });
  }
}
