// GET /api/integrations?category=X - lists all connect-tools providers with
// their real configured/connected status for this category.
import { NextRequest, NextResponse } from "next/server";
import { INTEGRATIONS, isProviderConfigured, tokensVisibleTo } from "@/lib/integrations";
import { getEnv } from "@/lib/env";
import { parseOwnLlmConfig } from "@/lib/llm";
import { requireCategory, requireSession, authErrorResponse } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  let category: string;
  let viewer: { role: string; userId: string };
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
    viewer = await requireSession();
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  let connected: Record<string, { account_label: string | null; connected_at: string; last_used_at: string | null; config: Record<string, unknown> }> = {};
  let issued: Array<{ id: string; provider: string; created_at: string; expires_at: string; last_used_at: string | null; revoked_at: string | null; created_by: string | null }> = [];
  if (getEnv("SUPABASE_URL") && getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
    try {
      const { listConnectedProviders, listIssuedTokens } = await import("@/lib/supabase");
      [connected, issued] = await Promise.all([listConnectedProviders(category), listIssuedTokens(category)]);
    } catch {
      // fall through with nothing connected
    }
  }

  // A client sees only their own connections: tokens they generated, and
  // not the "status" provider (Claude), which reflect our server's
  // own model key rather than anything the client connected.
  const tokens = tokensVisibleTo(issued, viewer);
  const isClient = viewer.role === "client";
  const visible = Object.values(INTEGRATIONS).filter((cfg) => !(isClient && cfg.kind === "status"));

  const providers = visible.map((cfg) => {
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
          : cfg.id === "own_llm"
            ? !!connected.own_llm && parseOwnLlmConfig(connected.own_llm.config) !== null
            : !!connected[cfg.id],
      accountLabel: connected[cfg.id]?.account_label ?? null,
      lastUsedAt: connected[cfg.id]?.last_used_at ?? null,
      config: connected[cfg.id]?.config ?? {},
      placeholder: cfg.kind === "apikey" ? cfg.placeholder : null,
      extraField: cfg.kind === "apikey" ? cfg.extraField ?? null : null,
    };
  });

  // Clients never see the Claude status row, so availability of the
  // platform's own agent is reported on its own instead of being inferred from it.
  const platformReady = isProviderConfigured("claude");

  return NextResponse.json({ ok: true, providers, tokens, platformReady });
}
