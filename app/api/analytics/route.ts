// GET /api/analytics?category=X - everything AnalyticsView needs to render
// charts, in one round trip (used both by the standalone /analytics page and
// the embedded Analytics view inside Context Manager).
import { NextRequest, NextResponse } from "next/server";
import { getOverview, getVisibility, getAgents, getSources, getPages, getVisibilityByVertical } from "@/lib/metrics";
import { getVerticals } from "@/lib/queries";
import { requireSession, resolveCategory, resolveAllowedAgents, authErrorResponse } from "@/lib/auth/session";
import { currentGroup } from "@/lib/agentGroupServer";
import { availableGroups } from "@/lib/agentGroup";
import { featuresFor } from "@/lib/clientFeaturesServer";
import { getAgentTier } from "@/lib/agents";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  let category: string;
  let allowedAgents: Set<string>;
  let groups: ReturnType<typeof availableGroups>;
  try {
    const session = await requireSession();
    category = resolveCategory(session, req.nextUrl.searchParams.get("category"));
    allowedAgents = new Set(resolveAllowedAgents(session));
    groups = availableGroups(session, (await featuresFor(session)).ai_models);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  const group = await currentGroup();
  const [overview, visibility, agents, sources, pages, byVertical, verticals] = await Promise.all([
    getOverview(category, group),
    getVisibility(category, group),
    getAgents(category),
    getSources(category, group),
    getPages(category, group),
    getVisibilityByVertical(category, group),
    getVerticals(category),
  ]);

  // Legacy Claude Code subagent sessions count with coding agents for anyone who has Claude Code.
  const legacyVisible = group === "coding-agent" && allowedAgents.has("claude-code-sdk");

  return NextResponse.json({
    ok: true,
    group,
    // Trend history is recorded across both groups, so only show it to viewers who can see both.
    canSeeTrend: groups.length === 2,
    overview,
    visibility,
    agents: agents.filter(
      (a) => getAgentTier(a.agent) === group && (allowedAgents.has(a.agent) || (legacyVisible && a.agent === "claude-code"))
    ),
    sources,
    pages,
    byVertical,
    verticals,
  });
}

