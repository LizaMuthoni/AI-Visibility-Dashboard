// PUT /api/fixes/confidence - admin/team only: set (or clear, with score: null)
// a manual confidence override for a fix. The calculated score stays visible
// beside it; see lib/fixEvidence.ts. Body: { category, fixTitle, score, note }.
import { DEFAULT_CATEGORY } from "@/lib/defaultCategory";
import { NextRequest, NextResponse } from "next/server";
import { requireSession, authErrorResponse } from "@/lib/auth/session";
import { setFixConfidenceOverride } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function PUT(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const fixTitle = typeof body?.fixTitle === "string" ? body.fixTitle.trim() : "";
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, 500) : "";
  const clearing = body?.score === null;
  const score = Number(body?.score);

  if (!fixTitle) return NextResponse.json({ ok: false, error: "fixTitle is required" }, { status: 400 });
  if (!clearing && (!Number.isFinite(score) || score < 0 || score > 100)) {
    return NextResponse.json({ ok: false, error: "score must be a number from 0 to 100, or null to clear" }, { status: 400 });
  }
  if (!clearing && note.length < 8) {
    return NextResponse.json({ ok: false, error: "Say why you are overriding the calculated score (at least 8 characters)." }, { status: 400 });
  }

  let category: string;
  try {
    const session = await requireSession();
    if (session.role !== "admin" && session.role !== "team") {
      return NextResponse.json({ ok: false, error: "Admin or team access required." }, { status: 403 });
    }
    category = typeof body?.category === "string" && body.category.trim() ? body.category.trim() : DEFAULT_CATEGORY;
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  try {
    await setFixConfidenceOverride(category, fixTitle, clearing ? null : Math.round(score), clearing ? null : note);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
