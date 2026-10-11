// GET /api/analytics?category=X - everything AnalyticsView needs to render
// charts, in one round trip (used both by the standalone /analytics page and
// the embedded Analytics view inside Context Manager).
import { NextRequest, NextResponse } from "next/server";
import { getOverview, getVisibility, getAgents, getSources, getPages } from "@/lib/metrics";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const category = req.nextUrl.searchParams.get("category")?.trim() || "cloudinary";

  const [overview, visibility, agents, sources, pages] = await Promise.all([
    getOverview(category),
    getVisibility(category),
    getAgents(category),
    getSources(category),
    getPages(category),
  ]);

  return NextResponse.json({ ok: true, overview, visibility, agents, sources, pages });
}
