// GET /api/admin/monitoring/integrations - cross-category MCP connection
// overview (AgentSq Plugin) for the admin Monitoring page's Integrations
// tab: which categories have ever connected, last-used time, calls today.
import { NextResponse } from "next/server";
import { requireAdmin, authErrorResponse } from "@/lib/auth/session";
import { listMcpIntegrationsOverview } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAdmin();
    const integrations = await listMcpIntegrationsOverview();
    return NextResponse.json({ ok: true, integrations });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return NextResponse.json(auth.body, { status: auth.status });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
