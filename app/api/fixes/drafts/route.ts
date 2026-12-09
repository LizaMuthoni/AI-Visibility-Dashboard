// GET   /api/fixes/drafts?category=X&fixTitle=Y - stored draft versions for a fix (newest first).
// PATCH /api/fixes/drafts - { category, draftId, action: "approve" | "apply", reference? }
//   approve: a person signs off this exact version for publishing.
//   apply:   records where the approved draft was actually implemented
//            (URL / PR / commit / short description) and moves the fix to
//            change_state=implemented.
// POST  /api/fixes/drafts - { category, fixTitle, body, note? } stores a draft
//   the customer produced in their own LLM as a new, unapproved version.
import { NextRequest, NextResponse } from "next/server";
import { requireSession, resolveCategory, authErrorResponse } from "@/lib/auth/session";
import {
  listFixDrafts,
  getFixDraft,
  approveFixDraft,
  recordDraftApplication,
  saveFixDraft,
  setFixExecutionRoute,
  setFixChangeState,
  getFixStatuses,
  deleteFixDraft,
} from "@/lib/supabase";
import { draftCanBeDeleted } from "@/lib/fixCleanup";
import { getDraftApprovalPolicy, type DraftApprovalPolicy } from "@/lib/draftApproval";
import type { AuthSession } from "@/lib/auth/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_REFERENCE_LENGTH = 500;

export async function GET(req: NextRequest) {
  const fixTitle = req.nextUrl.searchParams.get("fixTitle")?.trim() ?? "";
  if (!fixTitle) {
    return NextResponse.json({ ok: false, error: "fixTitle is required" }, { status: 400 });
  }

  let category: string;
  let policy: DraftApprovalPolicy;
  try {
    const session = await requireSession();
    category = resolveCategory(session, req.nextUrl.searchParams.get("category"));
    policy = await getDraftApprovalPolicy(session, category);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  try {
    return NextResponse.json({ ok: true, available: true, drafts: await listFixDrafts(category, fixTitle), policy });
  } catch {
    // fix_drafts isn't migrated yet - the panel falls back to unstored drafts.
    return NextResponse.json({ ok: true, available: false, drafts: [], policy });
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const fixTitle = typeof body?.fixTitle === "string" ? body.fixTitle.trim() : "";
  const text = typeof body?.body === "string" ? body.body.trim().slice(0, 20000) : "";
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, 500) : "";
  if (!fixTitle || text.length < 20) {
    return NextResponse.json({ ok: false, error: "fixTitle and the draft text (at least 20 characters) are required" }, { status: 400 });
  }

  let category: string;
  let email: string;
  let byTeam = false;
  try {
    const session = await requireSession();
    category = resolveCategory(session, typeof body?.category === "string" ? body.category : null);
    email = session.email || session.userId;
    byTeam = session.role !== "client";
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  try {
    const stored = await saveFixDraft(category, fixTitle, text, { feedback: note || undefined, route: "own_llm", createdBy: email });
    await setFixExecutionRoute(category, fixTitle, "own_llm");
    const current = (await getFixStatuses(category).catch(() => ({} as Record<string, { change_state: string }>)))[fixTitle];
    if (!current || current.change_state === "none") await setFixChangeState(category, fixTitle, "draft_returned");
    if (byTeam) {
      const { notifyFixEvent } = await import("@/lib/fixNotify");
      await notifyFixEvent({
        category,
        fixTitle,
        kind: "draft_returned",
        eventKey: `draft:${stored.id}`,
        summary: `Draft version ${stored.version} from the AgentSq team is ready to review.`,
      });
    }
    return NextResponse.json({ ok: true, stored });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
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
  let session: AuthSession;
  try {
    session = await requireSession();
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
      const policy = await getDraftApprovalPolicy(session, category);
      if (!policy.canApprove) {
        return NextResponse.json({ ok: false, error: policy.reason ?? "You can't approve drafts for this customer." }, { status: 403 });
      }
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

// DELETE /api/fixes/drafts?category=X&draftId=N - removes a draft nobody has approved or applied.
export async function DELETE(req: NextRequest) {
  const draftId = Number(req.nextUrl.searchParams.get("draftId"));
  if (!Number.isInteger(draftId) || draftId <= 0) {
    return NextResponse.json({ ok: false, error: "draftId is required" }, { status: 400 });
  }
  try {
    const session = await requireSession();
    const category = resolveCategory(session, req.nextUrl.searchParams.get("category"));
    const draft = await getFixDraft(draftId);
    if (!draft || draft.category !== category) {
      return NextResponse.json({ ok: false, error: "Draft not found." }, { status: 404 });
    }
    if (!draftCanBeDeleted(draft)) {
      return NextResponse.json({ ok: false, error: "An approved or applied draft is part of the record and can't be deleted." }, { status: 409 });
    }
    await deleteFixDraft(category, draftId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return NextResponse.json(auth.body, { status: auth.status });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
