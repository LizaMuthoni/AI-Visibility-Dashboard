// POST /api/integrations/[provider]/disconnect - removes a saved connection
// so the harness can offer a "Disconnect" action for testing/rotation.
import { NextRequest, NextResponse } from "next/server";
import { isIntegrationProvider } from "@/lib/integrations";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  if (!isIntegrationProvider(provider)) {
    return NextResponse.json({ ok: false, error: `Unknown provider "${provider}"` }, { status: 404 });
  }

  let requestedCategory: string | null = null;
  try {
    const body = await req.json();
    requestedCategory = typeof body?.category === "string" ? body.category : null;
  } catch {
    requestedCategory = req.nextUrl.searchParams.get("category");
  }

  let category: string;
  try {
    category = await requireCategory(requestedCategory);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  try {
    const { deleteIntegration, revokeIssuedTokensForProvider } = await import("@/lib/supabase");
    if (provider === "mcp" || provider === "vscode") {
      await revokeIssuedTokensForProvider(category, provider);
      await deleteIntegration(category, provider);
    } else await deleteIntegration(category, provider);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
