// GET /api/metrics-history?category=X - append-only visibility snapshots
// for the Overview/Analytics trend chart.
import { NextRequest, NextResponse } from "next/server";
import { getMetricsSnapshots } from "@/lib/supabase";
import { requireSession, resolveCategory, authErrorResponse } from "@/lib/auth/session";
import { availableGroups } from "@/lib/agentGroup";
import { featuresFor } from "@/lib/clientFeaturesServer";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  let category: string;
  let seesBothGroups: boolean;
  try {
    const session = await requireSession();
    category = resolveCategory(session, req.nextUrl.searchParams.get("category"));
    seesBothGroups = availableGroups(session, (await featuresFor(session)).ai_models).length === 2;
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }
  // Snapshots are recorded across all agents, so a client limited to one group must not see them.
  if (!seesBothGroups) return NextResponse.json({ ok: true, snapshots: [] });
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
