// GET /api/integrations?category=X - lists all 5 connect-tools providers
// with their real configured/connected status for this category.
import { NextRequest, NextResponse } from "next/server";
import { INTEGRATIONS, isProviderConfigured } from "@/lib/integrations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const category = req.nextUrl.searchParams.get("category");
  if (!category) {
    return NextResponse.json({ ok: false, error: "category is required" }, { status: 400 });
  }

  let connected: Record<string, { account_label: string | null; connected_at: string }> = {};
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      const { listConnectedProviders } = await import("@/lib/supabase");
      connected = await listConnectedProviders(category);
    } catch {
      // fall through with nothing connected
    }
  }

  const providers = Object.values(INTEGRATIONS).map((cfg) => ({
    id: cfg.id,
    name: cfg.name,
    description: cfg.description,
    configured: isProviderConfigured(cfg.id),
    connected: !!connected[cfg.id],
    accountLabel: connected[cfg.id]?.account_label ?? null,
  }));

  return NextResponse.json({ ok: true, providers });
}
