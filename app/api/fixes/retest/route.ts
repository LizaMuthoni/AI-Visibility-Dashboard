// GET /api/fixes/retest?category=&fixTitle= - list retests linked to a fix.
// POST /api/fixes/retest - { category, fixTitle, action: "baseline" } starts
// a retest by capturing the latest visibility snapshot as the baseline.
// PATCH /api/fixes/retest - { category, retestId, action: "compare" }
// captures the latest snapshot again and reports improved/no_change/
// regressed against that baseline. Manual for now - see lib/supabase.ts's
// startFixRetest/compareFixRetest for the planned path to triggering a
// real rerun of just this fix's sessions instead of waiting for the next
// scheduled aggregate.
import { NextRequest, NextResponse } from "next/server";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";
import { listFixRetests, startFixRetest, compareFixRetest } from "@/lib/supabase";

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
    const retest = await startFixRetest(category, fixTitle);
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

  try {
    await requireCategory(typeof body?.category === "string" ? body.category : null);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  try {
    const retest = await compareFixRetest(retestId);
    return NextResponse.json({ ok: true, retest });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
