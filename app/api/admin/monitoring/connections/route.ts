// GET /api/admin/monitoring/connections - the latest connection check for
// every client and tool, plus AgentSq's own GitHub token (ADM-08), for the
// Connections tab on Monitoring.
// POST - runs the checks now and emails the team about any that just stopped
// working. An admin ("Check now") or the daily workflow with
// Authorization: Bearer <CRON_SECRET> (.github/workflows/visibility-alerts.yml).
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, authErrorResponse, getSession } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";
import { listCategories } from "@/lib/metrics";
import { listConnectionChecks, runConnectionChecks } from "@/lib/connectionChecks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAdmin();
    const [categories, checks] = await Promise.all([listCategories(), listConnectionChecks()]);
    return NextResponse.json({ ok: true, categories: categories.map((c) => ({ slug: c.slug, brand: c.brand })), checks });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return NextResponse.json(auth.body, { status: auth.status });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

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

  const { logJobRun } = await import("@/lib/supabase");
  const trigger = isCron ? "cron" : "manual";
  try {
    const { checks, broken, alerted } = await runConnectionChecks();
    const failing = checks.filter((c) => c.state === "failing" || c.state === "expired").length;
    logJobRun("connection-checks", trigger, "success", `Checked ${checks.length} connections: ${failing} not working, ${broken.length} newly broken${alerted ? ", team alerted" : ""}.`).catch(() => {});
    return NextResponse.json({ ok: true, checks, broken, alerted });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logJobRun("connection-checks", trigger, "error", message).catch(() => {});
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
