// GET /api/admin/monitoring/audit?actor=&category=&type= - the admin audit
// log (ADM-12), newest first, for Monitoring's Audit tab: who changed what,
// when, and the before and after. Read-only: the table is append-only.
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, authErrorResponse } from "@/lib/auth/session";
import { listAdminAudit, listAuditActors } from "@/lib/adminAuditLog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    await requireAdmin();
    const p = req.nextUrl.searchParams;
    const filters = { actor: p.get("actor") || undefined, category: p.get("category") || undefined, type: p.get("type") || undefined };
    const [events, actors] = await Promise.all([listAdminAudit(filters), listAuditActors()]);
    return NextResponse.json({ ok: true, events, actors });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return NextResponse.json(auth.body, { status: auth.status });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
