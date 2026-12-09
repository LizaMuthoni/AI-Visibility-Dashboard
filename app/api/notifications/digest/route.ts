// POST /api/notifications/digest - sends each category's waiting fix
// notifications as one daily digest (IMP-08). Called by the daily GitHub
// workflow with Authorization: Bearer <CRON_SECRET> (see
// .github/workflows/visibility-alerts.yml), or by an admin; body.category
// limits it to one category.
import { NextRequest, NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { getSession } from "@/lib/auth/session";
import { sendDailyDigests } from "@/lib/fixNotify";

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
  const onlyCategory = typeof body?.category === "string" ? body.category.trim() : undefined;
  const trigger = isCron ? "cron" : "manual";
  const { logJobRun } = await import("@/lib/supabase");
  try {
    const results = await sendDailyDigests(onlyCategory);
    const events = results.reduce((n, r) => n + r.events, 0);
    logJobRun("fix-digests", trigger, "success", `Sent ${results.length} digest(s) covering ${events} event(s).`).catch(() => {});
    return NextResponse.json({ ok: true, results });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logJobRun("fix-digests", trigger, "error", message).catch(() => {});
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
