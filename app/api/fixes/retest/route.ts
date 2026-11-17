// GET /api/fixes/retest?category=&fixTitle= - list retests linked to a fix.
// POST /api/fixes/retest - { category, fixTitle, requestRerun?: true } starts
// a retest by snapshotting the fix's questions as measured before the change
// went live as the baseline. With requestRerun, also flags it for
// scripts/retest-runner.ts to pick up and rerun just this fix's linked
// questions on demand (see lib/supabase.ts's requestFixRerun) instead of
// waiting for the next scheduled run.
// PATCH /api/fixes/retest - { category, retestId, action: "compare" }
// measures the same questions from the latest run since the change went live
// and reports improved/no_change/regressed against that baseline.
import { NextRequest, NextResponse } from "next/server";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";
import { listFixRetests, startFixRetest, compareFixRetest, requestFixRerun, getFixRetest, RetestUnavailableError, type FixRetest } from "@/lib/supabase";
import type { RetestComparison, RetestMeasurement } from "@/lib/fixRetest";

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
  return {
    ...rest,
    question_ids: JSON.parse(question_ids_json || "[]") as string[],
    baseline: presentMeasurement(baseline_json),
    retest: presentMeasurement(retest_json),
    comparison: comparison_json ? (JSON.parse(comparison_json) as RetestComparison) : null,
  };
}

function errorResponse(err: unknown) {
  return NextResponse.json(
    { ok: false, error: err instanceof Error ? err.message : String(err) },
    { status: err instanceof RetestUnavailableError ? 409 : 500 }
  );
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
    const retest = body?.requestRerun ? await requestFixRerun(category, fixTitle) : await startFixRetest(category, fixTitle);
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
    // Same answer for "doesn't exist" and "belongs to another category".
    const existing = await getFixRetest(retestId);
    if (!existing || existing.category !== category) {
      return NextResponse.json({ ok: false, error: "Retest not found" }, { status: 404 });
    }
    const retest = await compareFixRetest(retestId);
    return NextResponse.json({ ok: true, retest: presentRetest(retest) });
  } catch (err) {
    return errorResponse(err);
  }
}
