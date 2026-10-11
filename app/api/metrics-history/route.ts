// GET /api/metrics-history?category=X - append-only visibility snapshots
// for the Overview/Analytics trend chart.
import { NextRequest, NextResponse } from "next/server";
import { getMetricsSnapshots } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const category = req.nextUrl.searchParams.get("category")?.trim() || "cloudinary";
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
