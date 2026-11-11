// GET /api/fixes/owners - id + name only for every team member, so any
// signed-in session (not just admins) can populate a fix's owner picker.
// Deliberately narrower than /api/admin/team (which also returns email/
// role/status and requires admin) - this is just enough to label a fix.
import { NextResponse } from "next/server";
import { requireSession, authErrorResponse } from "@/lib/auth/session";
import { listTeamMembers } from "@/lib/auth/team";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireSession();
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  try {
    const members = await listTeamMembers();
    const owners = members.filter((m) => m.status !== "suspended").map((m) => ({ id: m.id, name: m.name }));
    return NextResponse.json({ ok: true, owners });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
