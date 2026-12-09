// GET /api/fixes/retest?category=&fixTitle= - list retests linked to a fix.
// POST /api/fixes/retest - { category, fixTitle, requestRerun?: true } starts
// a retest by snapshotting the fix's questions as measured before the change
// went live as the baseline. While the change is under a day old it answers
// 409 { needsConfirm: true } with a warning; resend with confirm: true to
// start anyway (IMP-06). With requestRerun, also flags it for
// scripts/retest-runner.ts to pick up and rerun just this fix's linked
// questions on demand (see lib/supabase.ts's requestFixRerun) instead of
// waiting for the next scheduled run.
// PATCH /api/fixes/retest - { category, retestId, action: "compare" }
// measures the same questions from the latest run since the change went live
// and reports improved/no_change/regressed against that baseline.
import { NextRequest, NextResponse } from "next/server";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";
import {
  listFixRetests,
  startFixRetest,
  compareFixRetest,
  requestFixRerun,
  RetestNeedsConfirmError,
  RetestUnavailableError,
  type FixRetest,
} from "@/lib/supabase";
import type { RetestComparison, RetestMeasurement } from "@/lib/fixRetest";
import { checkRetest } from "@/lib/retestSafeguards";

export const dynamic = "force-dynamic";

/** What the fix panel needs from one side of a retest: which run, when, under
 *  what settings, and which sessions - not every per-session outcome. */
function presentMeasurement(json: string | null) {
  if (!json) return null;
  const m = JSON.parse(json) as RetestMeasurement;
  return {
    run_id: m.run_id,
    is_legacy: m.is_legacy,
    config: m.config,
    measured_from: m.measured_from,
    measured_to: m.measured_to,
    session_ids: m.outcomes.map((o) => o.session_id),
  };
}

function presentRetest(row: FixRetest) {
  const { baseline_json, retest_json, comparison_json, question_ids_json, ...rest } = row;
  const baseline = presentMeasurement(baseline_json);
  const retest = presentMeasurement(retest_json);
  return {
    ...rest,
    question_ids: JSON.parse(question_ids_json || "[]") as string[],
    baseline,
    retest,
    comparison: comparison_json ? (JSON.parse(comparison_json) as RetestComparison) : null,
    // Whether the stored result can be reported, and why not (IMP-06).
    check: checkRetest({
      ...row,
      retest_measured_from: retest?.measured_from ?? null,
      baseline_session_ids: baseline?.session_ids ?? null,
      retest_session_ids: retest?.session_ids ?? null,
    }),
  };
}

function errorResponse(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  // compareFixRetest answers "Retest not found" for another category's retest too.
  const status = err instanceof RetestUnavailableError ? 409 : message === "Retest not found" ? 404 : 500;
  return NextResponse.json({ ok: false, error: message, ...(err instanceof RetestNeedsConfirmError ? { needsConfirm: true } : {}) }, { status });
}

export async function GET(req: NextRequest) {
  const fixTitle = req.nextUrl.searchParams.get("fixTitle")?.trim() ?? "";
  if (!fixTitle) {
    return NextResponse.json({ ok: false, error: "fixTitle is required" }, { status: 400 });
  }

  let category: string;
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  try {
    const retests = await listFixRetests(category, fixTitle);
    return NextResponse.json({ ok: true, retests: retests.map(presentRetest) });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const fixTitle = typeof body?.fixTitle === "string" ? body.fixTitle.trim() : "";
  if (!fixTitle) {
    return NextResponse.json({ ok: false, error: "fixTitle is required" }, { status: 400 });
  }

  let category: string;
  try {
    category = await requireCategory(typeof body?.category === "string" ? body.category : null);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  try {
    const opts = { warnFirst: body?.confirm !== true };
    const retest = body?.requestRerun ? await requestFixRerun(category, fixTitle, opts) : await startFixRetest(category, fixTitle, opts);
    return NextResponse.json({ ok: true, retest: presentRetest(retest) });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const retestId = Number(body?.retestId);
  if (!Number.isFinite(retestId)) {
    return NextResponse.json({ ok: false, error: "A valid retestId is required" }, { status: 400 });
  }

  let category: string;
  try {
    category = await requireCategory(typeof body?.category === "string" ? body.category : null);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  try {
    const retest = await compareFixRetest(retestId, category);
    return NextResponse.json({ ok: true, retest: presentRetest(retest) });
  } catch (err) {
    return errorResponse(err);
  }
}
