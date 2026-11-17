// GET /api/integrations?category=X - lists all connect-tools providers with
// their real configured/connected status for this category.
import { NextRequest, NextResponse } from "next/server";
import { INTEGRATIONS, isProviderConfigured } from "@/lib/integrations";
import { getEnv } from "@/lib/env";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  let category: string;
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  let connected: Record<string, { account_label: string | null; connected_at: string; last_used_at: string | null; config: Record<string, unknown> }> = {};
  let tokens: Array<{ id: string; provider: string; created_at: string; expires_at: string; last_used_at: string | null; revoked_at: string | null }> = [];
  if (getEnv("SUPABASE_URL") && getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
    try {
      const { listConnectedProviders, listIssuedTokens } = await import("@/lib/supabase");
      [connected, tokens] = await Promise.all([listConnectedProviders(category), listIssuedTokens(category)]);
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
      connected: cfg.kind === "status"
        ? configured
        : cfg.kind === "token"
          ? tokens.some((token) => token.provider === cfg.id && !token.revoked_at && Date.parse(token.expires_at) > Date.now())
          : !!connected[cfg.id],
      accountLabel: connected[cfg.id]?.account_label ?? null,
      lastUsedAt: connected[cfg.id]?.last_used_at ?? null,
      config: connected[cfg.id]?.config ?? {},
      placeholder: cfg.kind === "apikey" ? cfg.placeholder : null,
      extraField: cfg.kind === "apikey" ? cfg.extraField ?? null : null,
    };
  });

  return NextResponse.json({ ok: true, providers, tokens });
}
