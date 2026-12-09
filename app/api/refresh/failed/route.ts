// POST /api/refresh/failed - { category, runUrl?, reason? }: the on-demand
// refresh workflow calls this from its last step when the run fails, so the
// team is emailed (D-02). Authorization: Bearer <CRON_SECRET> only, since a
// workflow has no session.
import { NextRequest, NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { alertRefreshFailed } from "@/lib/refreshAlerts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  const cronSecret = getEnv("CRON_SECRET");
  if (!bearer || !cronSecret || bearer !== cronSecret) {
    return NextResponse.json({ ok: false, error: "Not allowed." }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const category = typeof body?.category === "string" ? body.category.trim() : "";
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(category)) {
    return NextResponse.json({ ok: false, error: "A valid category is required." }, { status: 400 });
  }
  const runUrl = typeof body?.runUrl === "string" && /^https:\/\/github\.com\//.test(body.runUrl) ? body.runUrl : null;
  const reason = typeof body?.reason === "string" && body.reason.trim() ? body.reason.trim().slice(0, 500) : "The GitHub Actions refresh workflow failed.";

  const result = await alertRefreshFailed({ category, stage: "run", reason, runUrl });
  return NextResponse.json({ ok: true, ...result });
}
