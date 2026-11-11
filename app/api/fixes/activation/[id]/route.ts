// PATCH /api/fixes/activation/[id] - admin/team only: assign an owner,
// change status, or record the deliverable on an activation team ticket.
import { NextRequest, NextResponse } from "next/server";
import { requireSession, authErrorResponse } from "@/lib/auth/session";
import { updateActivationRequest, type ActivationStatus } from "@/lib/supabase";

export const dynamic = "force-dynamic";

const VALID_STATUSES: ActivationStatus[] = ["open", "in_progress", "resolved"];

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const requestId = Number(id);
  if (!Number.isFinite(requestId)) {
    return NextResponse.json({ ok: false, error: "Invalid ticket id" }, { status: 400 });
  }

  try {
    const session = await requireSession();
    if (session.role !== "admin" && session.role !== "team") {
      return NextResponse.json({ ok: false, error: "Admin or team access required." }, { status: 403 });
    }
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  const body = await req.json().catch(() => null);
  const status = body?.status as ActivationStatus | undefined;
  if (status !== undefined && !VALID_STATUSES.includes(status)) {
    return NextResponse.json({ ok: false, error: "status, if provided, must be valid" }, { status: 400 });
  }
  const ownerId = typeof body?.ownerId === "string" ? body.ownerId : body?.ownerId === null ? null : undefined;
  const deliverableNote = typeof body?.deliverableNote === "string" ? body.deliverableNote.trim().slice(0, 2000) : undefined;

  try {
    await updateActivationRequest(requestId, { status, ownerId, deliverableNote });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
