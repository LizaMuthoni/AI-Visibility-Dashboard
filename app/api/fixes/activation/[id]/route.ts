// PATCH /api/fixes/activation/[id] - admin/team only: assign an owner,
// change status, or record the deliverable on an activation team ticket.
import { NextRequest, NextResponse } from "next/server";
import { requireSession, authErrorResponse } from "@/lib/auth/session";
import { updateActivationRequest, getActivationRequest, type ActivationStatus } from "@/lib/supabase";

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
  const blockers = typeof body?.blockers === "string" ? body.blockers.trim().slice(0, 1000) : undefined;
  const nextStep = typeof body?.nextStep === "string" ? body.nextStep.trim().slice(0, 1000) : undefined;
  const completionEvidence = typeof body?.completionEvidence === "string" ? body.completionEvidence.trim().slice(0, 1000) : undefined;

  try {
    if (status === "resolved") {
      // Closing a ticket needs the deliverable and proof it is live, either in
      // this request or already on the ticket.
      const current = await getActivationRequest(requestId);
      if (!current) return NextResponse.json({ ok: false, error: "Ticket not found" }, { status: 404 });
      const note = deliverableNote ?? current.deliverable_note;
      const proof = completionEvidence ?? current.completion_evidence;
      if (!note || !proof) {
        return NextResponse.json(
          { ok: false, error: "To resolve a ticket, record the deliverable and the completion evidence (a URL, PR or commit)." },
          { status: 400 }
        );
      }
    }
    const request = await updateActivationRequest(requestId, { status, ownerId, deliverableNote, blockers, nextStep, completionEvidence });
    return NextResponse.json({ ok: true, request });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
