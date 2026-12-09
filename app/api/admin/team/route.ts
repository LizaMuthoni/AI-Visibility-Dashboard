// GET /api/admin/team - lists the internal team roster.
// POST /api/admin/team - adds a team member (body: { name, email, roleTitle }).
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, authErrorResponse } from "@/lib/auth/session";
import { listTeamMembers, createTeamMember } from "@/lib/auth/team";
import { logAdminChange } from "@/lib/adminAuditLog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAdmin();
    const members = await listTeamMembers();
    return NextResponse.json({ ok: true, members });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return NextResponse.json(auth.body, { status: auth.status });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireAdmin();
    const body = await req.json().catch(() => null);
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const email = typeof body?.email === "string" ? body.email.trim() : "";
    const roleTitle = typeof body?.roleTitle === "string" && body.roleTitle.trim() ? body.roleTitle.trim() : "Member";
    if (!name || !email) {
      return NextResponse.json({ ok: false, error: "name and email are required." }, { status: 400 });
    }
    const member = await createTeamMember(name, email, roleTitle);
    await logAdminChange(session, { action: "team_member.added", targetType: "team_member", target: email, after: { name, roleTitle } });
    return NextResponse.json({ ok: true, member });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return NextResponse.json(auth.body, { status: auth.status });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
