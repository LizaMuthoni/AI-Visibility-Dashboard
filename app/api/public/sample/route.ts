// GET /api/public/sample - the public sample report's headline numbers, for
// the marketing website (T-14). No sign-in; only the public sample category,
// only aggregates (see buildSampleSummary). Cached at the edge for 5 minutes.
import { NextRequest, NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { corsHeaders, buildSampleSummary } from "@/lib/publicApi";
import { PUBLIC_SAMPLE_CATEGORY } from "@/lib/publicSample";

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(req.headers.get("origin"), getEnv("PUBLIC_SITE_ORIGINS")) });
}

export async function GET(req: NextRequest) {
  const headers = corsHeaders(req.headers.get("origin"), getEnv("PUBLIC_SITE_ORIGINS"));
  try {
    const { getOverview, getVisibility, getVisibilityByVertical } = await import("@/lib/metrics");
    const [overview, visibility, byVertical] = await Promise.all([
      getOverview(PUBLIC_SAMPLE_CATEGORY),
      getVisibility(PUBLIC_SAMPLE_CATEGORY),
      getVisibilityByVertical(PUBLIC_SAMPLE_CATEGORY),
    ]);
    if (!overview) {
      return NextResponse.json({ ok: false, error: "The sample report isn't available yet." }, { status: 503, headers });
    }
    return NextResponse.json(
      { ok: true, sample: buildSampleSummary(PUBLIC_SAMPLE_CATEGORY, overview, visibility, byVertical) },
      { headers: { ...headers, "Cache-Control": "public, max-age=60, s-maxage=300, stale-while-revalidate=600" } }
    );
  } catch (err) {
    console.error("public sample failed:", (err as Error).message);
    return NextResponse.json({ ok: false, error: "The sample report couldn't be loaded." }, { status: 500, headers });
  }
}
