// GET /api/fixes/retest?category=&fixTitle= - list retests linked to a fix.
// POST /api/fixes/retest - { category, fixTitle, requestRerun?: true } starts
// a retest by capturing the latest visibility snapshot as the baseline. With
// requestRerun, also flags it for scripts/retest-runner.ts to pick up and
// run just this fix's linked sessions on demand (see lib/supabase.ts's
// requestFixRerun) instead of waiting for the next scheduled aggregate.
// PATCH /api/fixes/retest - { category, retestId, action: "compare" }
// captures the latest snapshot again and reports improved/no_change/
// regressed against that baseline.
import { NextRequest, NextResponse } from "next/server";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";
import { listFixRetests, startFixRetest, compareFixRetest, requestFixRerun } from "@/lib/supabase";

export const dynamic = "force-dynamic";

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
    return NextResponse.json({ ok: true, retests });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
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
    return NextResponse.json({ ok: true, retest });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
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
    return NextResponse.json({ ok: true, retest });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: message === "Retest not found" ? 404 : 500 });
  }
}
