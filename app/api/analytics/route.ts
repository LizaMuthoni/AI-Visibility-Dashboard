// GET /api/analytics?category=X - everything AnalyticsView needs to render
// charts, in one round trip (used both by the standalone /analytics page and
// the embedded Analytics view inside Context Manager).
import { NextRequest, NextResponse } from "next/server";
import { getOverview, getVisibility, getAgents, getSources, getPages, getVisibilityByVertical } from "@/lib/metrics";
import { getVerticals } from "@/lib/queries";
import { requireSession, resolveCategory, resolveAllowedAgents, authErrorResponse } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  let category: string;
  let allowedAgents: Set<string>;
  try {
    const session = await requireSession();
    category = resolveCategory(session, req.nextUrl.searchParams.get("category"));
    allowedAgents = new Set(resolveAllowedAgents(session));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  const [overview, visibility, agents, sources, pages, byVertical, verticals] = await Promise.all([
    getOverview(category),
    getVisibility(category),
    getAgents(category),
    getSources(category),
    getPages(category),
    getVisibilityByVertical(category),
    getVerticals(category),
  ]);

  return NextResponse.json({
    ok: true,
    overview,
    visibility,
    agents: agents.filter((a) => allowedAgents.has(a.agent)),
    sources,
    pages,
    byVertical,
    verticals,
  });
}

