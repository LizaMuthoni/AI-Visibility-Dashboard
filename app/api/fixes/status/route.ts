// PATCH /api/fixes/status - mark a fix as open/in_progress/done/ignored.
// Body: { category, fixTitle, status, note?, executionRoute?, changeState?,
// ownerId? }. A note is required when moving to in_progress or done (see
// components/FixDetailPanel.tsx) - enforced here too, not just
// client-side. A real note, not just any non-empty string -
// MIN_NOTE_LENGTH blocks low-effort one-character notes from satisfying
// the requirement. executionRoute/changeState/ownerId are independent of
// status - see lib/supabase.ts for why "done" alone can't distinguish a
// returned draft from a verified, shipped change.
// GET /api/fixes/status?category=&fixTitle= - the audit trail of every
// status change on this fix (fix_status_history), newest first.
import { NextRequest, NextResponse } from "next/server";
import {
  setFixStatus,
  getFixStatusHistory,
  setFixExecutionRoute,
  setFixChangeState,
  setFixOwner,
  type FixStatus,
  type ExecutionRoute,
  type ChangeState,
} from "@/lib/supabase";
import { requireCategory, authErrorResponse, getSession } from "@/lib/auth/session";
import { resolveFixTitle } from "@/lib/queries";

export const dynamic = "force-dynamic";

const VALID: FixStatus[] = ["open", "in_progress", "done", "ignored"];
const VALID_ROUTES: ExecutionRoute[] = ["agent", "own_llm", "activation"];
const VALID_CHANGE_STATES: ChangeState[] = ["none", "handoff_sent", "draft_returned", "implemented"];
const NOTE_REQUIRED: FixStatus[] = ["in_progress", "done"];
const MIN_NOTE_LENGTH = 8;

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
    const history = await getFixStatusHistory(category, fixTitle);
    return NextResponse.json({ ok: true, history });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => null);
  let fixTitle = typeof body?.fixTitle === "string" ? body.fixTitle.trim() : "";
  const fixIdParam = typeof body?.fixId === "string" ? body.fixId.trim() : "";
  const status = body?.status as FixStatus | undefined;
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, 500) : "";
  const executionRoute = body?.executionRoute as ExecutionRoute | undefined;
  const changeState = body?.changeState as ChangeState | undefined;
  const ownerId = typeof body?.ownerId === "string" ? body.ownerId : body?.ownerId === null ? null : undefined;

  if (!fixTitle && !fixIdParam) {
    return NextResponse.json({ ok: false, error: "fixId or fixTitle is required" }, { status: 400 });
  }
  if (status !== undefined && !VALID.includes(status)) {
    return NextResponse.json({ ok: false, error: "status, if provided, must be valid" }, { status: 400 });
  }
  if (executionRoute !== undefined && !VALID_ROUTES.includes(executionRoute)) {
    return NextResponse.json({ ok: false, error: "executionRoute, if provided, must be valid" }, { status: 400 });
  }
  if (changeState !== undefined && !VALID_CHANGE_STATES.includes(changeState)) {
    return NextResponse.json({ ok: false, error: "changeState, if provided, must be valid" }, { status: 400 });
  }
  if (status === undefined && executionRoute === undefined && changeState === undefined && ownerId === undefined) {
    return NextResponse.json({ ok: false, error: "status, executionRoute, changeState, or ownerId is required" }, { status: 400 });
  }
  if (status && NOTE_REQUIRED.includes(status) && note.length < MIN_NOTE_LENGTH) {
    return NextResponse.json(
      { ok: false, error: `A real note (at least ${MIN_NOTE_LENGTH} characters) is required for this status change` },
      { status: 400 }
    );
  }

  let category: string;
  try {
    category = await requireCategory(typeof body?.category === "string" ? body.category.trim() : null);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  try {
    if (fixIdParam) {
      const resolved = await resolveFixTitle(category, { fixId: fixIdParam });
      if (!resolved) return NextResponse.json({ ok: false, error: "Fix not found" }, { status: 404 });
      fixTitle = resolved;
    }
    if (status) {
      const session = await getSession();
      await setFixStatus(category, fixTitle, status, note || undefined, { type: "user", label: session?.email ?? null });
    }
    if (executionRoute) await setFixExecutionRoute(category, fixTitle, executionRoute);
    if (changeState) await setFixChangeState(category, fixTitle, changeState);
    if (ownerId !== undefined) await setFixOwner(category, fixTitle, ownerId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
