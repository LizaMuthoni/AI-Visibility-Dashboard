// POST /api/alerts/check - runs checkVisibilityAlerts for every category
// (or one via body.category). Two ways to call it:
//  - An admin session (manual "check now" button).
//  - Authorization: Bearer <CRON_SECRET> (the scheduled GitHub Actions
//    workflow - see .github/workflows/visibility-alerts.yml), since a
//    cron job has no browser session to authenticate with.
import { NextRequest, NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { getSession } from "@/lib/auth/session";
import { listCategories } from "@/lib/metrics";
import { checkVisibilityAlerts } from "@/lib/alerts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  const cronSecret = getEnv("CRON_SECRET");
  const isCron = !!bearer && !!cronSecret && bearer === cronSecret;

  if (!isCron) {
    const session = await getSession();
    if (!session || session.role !== "admin") {
      return NextResponse.json({ ok: false, error: "Admin access required." }, { status: 403 });
    }
  }

  const body = await req.json().catch(() => null);
  const onlyCategory = typeof body?.category === "string" ? body.category.trim() : null;
  const trigger = isCron ? "cron" : "manual";

  try {
    const categories = onlyCategory ? [{ slug: onlyCategory }] : await listCategories();
    const results = await Promise.all(categories.map((c) => checkVisibilityAlerts(c.slug)));
    const alerted = results.filter((r) => r.alerted).length;
    const { logJobRun } = await import("@/lib/supabase");
    logJobRun("visibility-alerts", trigger, "success", `Checked ${results.length} categories, alerted on ${alerted}.`).catch(() => {});
    return NextResponse.json({ ok: true, results });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const { logJobRun } = await import("@/lib/supabase");
    logJobRun("visibility-alerts", trigger, "error", message).catch(() => {});
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
