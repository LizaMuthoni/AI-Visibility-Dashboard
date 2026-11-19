// GET /api/activation/queue - admin/team only: every activation ticket across
// customers, open work first, for the team's queue page.
import { NextResponse } from "next/server";
import { requireSession, authErrorResponse } from "@/lib/auth/session";
import { listActivationQueue } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireSession();
    if (session.role !== "admin" && session.role !== "team") {
      return NextResponse.json({ ok: false, error: "Admin or team access required." }, { status: 403 });
    }
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  try {
    return NextResponse.json({ ok: true, requests: await listActivationQueue() });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
