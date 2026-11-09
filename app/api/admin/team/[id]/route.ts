// PATCH /api/admin/team/[id] - body can include `name`, `roleTitle`,
// `status`, `password` (creates a login if none exists yet, otherwise
// resets it), and/or `authRole` (admin/team - requires a login to exist).
// DELETE - removes the team member from the roster (and their login, if
// one was provisioned).
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, authErrorResponse } from "@/lib/auth/session";
import { updateTeamMember, removeTeamMember, createTeamLogin, resetTeamPassword, updateTeamAuthRole, listTeamMembers } from "@/lib/auth/team";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_STATUSES = new Set(["active", "invited", "suspended"]);
const VALID_AUTH_ROLES = new Set(["admin", "team"]);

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
    if (Object.keys(updates).length > 0) await updateTeamMember(id, updates);

    if (body?.password !== undefined) {
      const password = typeof body.password === "string" ? body.password : "";
      if (password.length < 8) {
        return NextResponse.json({ ok: false, error: "password must be at least 8 characters." }, { status: 400 });
      }
      const requestedRole = typeof body.authRole === "string" && VALID_AUTH_ROLES.has(body.authRole) ? body.authRole : "team";
      const existing = (await listTeamMembers()).find((m) => m.id === id);
      if (existing?.authUserId) {
        await resetTeamPassword(id, password);
      } else {
        await createTeamLogin(id, password, requestedRole as "admin" | "team");
      }
    } else if (body?.authRole !== undefined) {
      if (typeof body.authRole !== "string" || !VALID_AUTH_ROLES.has(body.authRole)) {
        return NextResponse.json({ ok: false, error: "authRole must be admin or team." }, { status: 400 });
      }
      await updateTeamAuthRole(id, body.authRole as "admin" | "team");
    }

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
