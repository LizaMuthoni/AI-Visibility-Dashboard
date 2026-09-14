// POST /api/integrations/[provider]/disconnect - removes a saved connection
// so the harness can offer a "Disconnect" action for testing/rotation.
import { NextRequest, NextResponse } from "next/server";
import { isIntegrationProvider } from "@/lib/integrations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  if (!isIntegrationProvider(provider)) {
    return NextResponse.json({ ok: false, error: `Unknown provider "${provider}"` }, { status: 404 });
  }

  let category = "";
  try {
    const body = await req.json();
    category = typeof body?.category === "string" ? body.category : "";
  } catch {
    category = req.nextUrl.searchParams.get("category") || "";
  }
  if (!category) {
    return NextResponse.json({ ok: false, error: "category is required" }, { status: 400 });
  }

  try {
    const { deleteIntegration } = await import("@/lib/supabase");
    await deleteIntegration(category, provider);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
