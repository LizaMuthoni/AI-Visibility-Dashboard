// GET /api/context-manager/sessions/[id] - loads the full message transcript
// for one past Context Manager chat session, so clicking a "Recent" item can
// resume that conversation instead of starting over.
import { NextRequest, NextResponse } from "next/server";
import { getEnv } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  if (!getEnv("SUPABASE_URL") || !getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
    return NextResponse.json({ ok: true, messages: [] });
  }

  try {
    const { getChatMessages } = await import("@/lib/supabase");
    const messages = await getChatMessages(id);
    return NextResponse.json({ ok: true, messages });
  } catch (err) {
    console.warn("Failed to load chat messages:", err instanceof Error ? err.message : err);
    return NextResponse.json({ ok: true, messages: [] });
  }
}
