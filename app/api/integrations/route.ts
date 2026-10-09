// GET /api/integrations?category=X - lists all connect-tools providers with
// their real configured/connected status for this category.
import { NextRequest, NextResponse } from "next/server";
import { INTEGRATIONS, isProviderConfigured } from "@/lib/integrations";
import { getEnv } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const category = req.nextUrl.searchParams.get("category");
  if (!category) {
    return NextResponse.json({ ok: false, error: "category is required" }, { status: 400 });
  }

  let connected: Record<string, { account_label: string | null; connected_at: string }> = {};
  if (getEnv("SUPABASE_URL") && getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
    try {
      const { listConnectedProviders } = await import("@/lib/supabase");
      connected = await listConnectedProviders(category);
    } catch {
      // fall through with nothing connected
    }
  }

  const providers = Object.values(INTEGRATIONS).map((cfg) => {
    const configured = isProviderConfigured(cfg.id);
    return {
      id: cfg.id,
      name: cfg.name,
      description: cfg.description,
      kind: cfg.kind,
      configured,
      // "status" providers (Claude/Codex/MCP/VS Code) have no OAuth save
      // step - their connection reflects the live server config directly.
      connected: cfg.kind === "status" ? configured : !!connected[cfg.id],
      accountLabel: connected[cfg.id]?.account_label ?? null,
    };
  });

  return NextResponse.json({ ok: true, providers });
}
