// GET   /api/fixes/drafts?category=X&fixTitle=Y - stored draft versions for a fix (newest first).
// PATCH /api/fixes/drafts - { category, draftId, action: "approve" | "apply", reference? }
//   approve: a person signs off this exact version for publishing.
//   apply:   records where the approved draft was actually implemented
//            (URL / PR / commit / short description) and moves the fix to
//            change_state=implemented.
import { NextRequest, NextResponse } from "next/server";
import { requireSession, resolveCategory, authErrorResponse } from "@/lib/auth/session";
import { listFixDrafts, getFixDraft, approveFixDraft, recordDraftApplication } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_REFERENCE_LENGTH = 500;

export async function GET(req: NextRequest) {
  const fixTitle = req.nextUrl.searchParams.get("fixTitle")?.trim() ?? "";
  if (!fixTitle) {
    return NextResponse.json({ ok: false, error: "fixTitle is required" }, { status: 400 });
  }

  let category: string;
  try {
    const session = await requireSession();
    category = resolveCategory(session, req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  try {
    return NextResponse.json({ ok: true, available: true, drafts: await listFixDrafts(category, fixTitle) });
  } catch {
    // fix_drafts isn't migrated yet - the panel falls back to unstored drafts.
    return NextResponse.json({ ok: true, available: false, drafts: [] });
  }
}

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const draftId = Number(body?.draftId);
  const action = body?.action;
  if (!Number.isInteger(draftId) || draftId <= 0 || (action !== "approve" && action !== "apply")) {
    return NextResponse.json({ ok: false, error: "draftId and action (approve | apply) are required" }, { status: 400 });
  }

  let category: string;
  let email: string;
  try {
    const session = await requireSession();
    category = resolveCategory(session, typeof body?.category === "string" ? body.category : null);
    email = session.email || session.userId;
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  try {
    const draft = await getFixDraft(draftId);
    // Same response for "doesn't exist" and "belongs to another category", so
    // draft ids can't be probed across customers.
    if (!draft || draft.category !== category) {
      return NextResponse.json({ ok: false, error: "Draft not found" }, { status: 404 });
    }

    if (action === "approve") {
      return NextResponse.json({ ok: true, draft: await approveFixDraft(draftId, email) });
    }

    if (!draft.approved_at) {
      return NextResponse.json({ ok: false, error: "Approve the draft before recording it as applied." }, { status: 409 });
    }
    const reference = typeof body?.reference === "string" ? body.reference.trim() : "";
    if (!reference) {
      return NextResponse.json({ ok: false, error: "reference is required - say where this was applied." }, { status: 400 });
    }
    return NextResponse.json({
      ok: true,
      draft: await recordDraftApplication(draftId, reference.slice(0, MAX_REFERENCE_LENGTH)),
    });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
