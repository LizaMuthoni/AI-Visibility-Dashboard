import { NextRequest, NextResponse } from "next/server";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function PUT(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const channelId = typeof body?.channel_id === "string" ? body.channel_id.trim() : "";
  if (!channelId || channelId.length > 200) return NextResponse.json({ ok: false, error: "A valid Slack channel ID is required" }, { status: 400 });
  let category: string;
  try {
    category = await requireCategory(typeof body?.category === "string" ? body.category : null);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }
  try {
    const { getIntegrationConfig, saveIntegrationConfig } = await import("@/lib/supabase");
    const current = await getIntegrationConfig(category, "slack");
    await saveIntegrationConfig(category, "slack", { ...current, channel_id: channelId });
    return NextResponse.json({ ok: true, channel_id: channelId });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}