// GET /api/fixes/summary?category=X - aggregate fix status counts, for the
// Analytics "Fix progress" section (distinct from the Fix list page, which
// shows full per-fix detail rather than a rollup). Also reports which
// execution route fixes are using, how many have a draft/implemented
// change, and the retest funnel - so Analytics can show WHERE things stall,
// not just the current open/in_progress/done/ignored split.
import { NextRequest, NextResponse } from "next/server";
import { getFixes } from "@/lib/queries";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";
import { getFixRetestFunnel, getWorkflowMetrics } from "@/lib/supabase";

export const dynamic = "force-dynamic";

// A fix sitting in_progress longer than this is flagged as stalled - not a
// hard rule, just a signal for the "where does work stall" question.
const STALL_THRESHOLD_DAYS = 14;

export async function GET(req: NextRequest) {
  let category: string;
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }
  const fixes = await getFixes(category);

  const byStatus = { open: 0, in_progress: 0, done: 0, ignored: 0 };
  const byRoute = { agent: 0, own_llm: 0, activation: 0, none: 0 };
  const byChangeState = { none: 0, handoff_sent: 0, draft_returned: 0, implemented: 0 };
  const now = Date.now();
  let stalledInProgress = 0;
  let oldestOpenDays = 0;

  for (const f of fixes) {
    byStatus[f.status]++;
    byRoute[f.execution_route ?? "none"]++;
    byChangeState[f.change_state]++;

    if (f.status_changed_at) {
      const ageDays = (now - new Date(f.status_changed_at).getTime()) / 86_400_000;
      if (f.status === "in_progress" && ageDays > STALL_THRESHOLD_DAYS) stalledInProgress++;
      if (f.status === "open") oldestOpenDays = Math.max(oldestOpenDays, ageDays);
    }
  }

  let retestFunnel = { pending: 0, improved: 0, no_change: 0, regressed: 0 };
  try {
    retestFunnel = await getFixRetestFunnel(category);
  } catch {
    // fix_retests table may not be migrated yet.
  }

  const workflow = await getWorkflowMetrics(category).catch(() => null);

  return NextResponse.json({
    ok: true,
    total: fixes.length,
    byStatus,
    byRoute,
    byChangeState,
    stalledInProgress,
    oldestOpenDays: Math.round(oldestOpenDays),
    retestFunnel,
    workflow,
  });
}
