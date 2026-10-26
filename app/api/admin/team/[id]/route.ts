// PATCH /api/admin/team/[id] - body can include `name`, `roleTitle`, `status`.
// DELETE - removes the team member from the roster.
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, authErrorResponse } from "@/lib/auth/session";
import { updateTeamMember, removeTeamMember } from "@/lib/auth/team";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_STATUSES = new Set(["active", "invited", "suspended"]);

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
    const { id } = await params;
    const body = await req.json().catch(() => null);

    const updates: { name?: string; roleTitle?: string; status?: "active" | "invited" | "suspended" } = {};
    if (typeof body?.name === "string" && body.name.trim()) updates.name = body.name.trim();
    if (typeof body?.roleTitle === "string" && body.roleTitle.trim()) updates.roleTitle = body.roleTitle.trim();
    if (typeof body?.status === "string") {
      if (!VALID_STATUSES.has(body.status)) {
        return NextResponse.json({ ok: false, error: "status must be active, invited, or suspended." }, { status: 400 });
      }
      updates.status = body.status;
    }

    await updateTeamMember(id, updates);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return NextResponse.json(auth.body, { status: auth.status });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
    const { id } = await params;
    await removeTeamMember(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return NextResponse.json(auth.body, { status: auth.status });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
