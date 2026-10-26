// GET /api/integrations/[provider]/connect?category=X - starts the real
// OAuth flow by redirecting the browser to the provider's authorize page.
import { NextRequest, NextResponse } from "next/server";
import { isIntegrationProvider, isOAuthProvider, isProviderConfigured, buildAuthorizeUrl } from "@/lib/integrations";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;

  let category: string;
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  if (!isIntegrationProvider(provider) || !isOAuthProvider(provider)) {
    return NextResponse.json({ ok: false, error: `Unknown provider "${provider}"` }, { status: 404 });
  }

  if (!isProviderConfigured(provider)) {
    const url = new URL(`/context-manager`, req.nextUrl.origin);
    url.searchParams.set("category", category);
    url.searchParams.set("integration_error", `${provider} is not configured on the server yet.`);
    return NextResponse.redirect(url);
  }

  return NextResponse.redirect(buildAuthorizeUrl(provider, category));
}
