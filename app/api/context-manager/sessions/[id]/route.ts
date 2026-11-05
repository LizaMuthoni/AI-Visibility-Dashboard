// GET /api/context-manager/sessions/[id] - loads the full message transcript
// for one past Context Manager chat session, so clicking a "Recent" item can
// resume that conversation instead of starting over.
import { NextRequest, NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { requireSession, authErrorResponse } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  let session;
  try {
    session = await requireSession();
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  if (!getEnv("SUPABASE_URL") || !getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
    return NextResponse.json({ ok: true, messages: [] });
  }

  try {
    const { getChatSessionMeta, getChatMessages } = await import("@/lib/supabase");
    const meta = await getChatSessionMeta(id);
    if (session.role === "client" && meta && meta.category !== session.category) {
      return NextResponse.json({ ok: false, error: "Not found." }, { status: 404 });
    }
    const messages = await getChatMessages(id);
    return NextResponse.json({ ok: true, messages, agentId: meta?.agent_id ?? null, projectId: meta?.project_id ?? null });
  } catch (err) {
    console.warn("Failed to load chat messages:", err instanceof Error ? err.message : err);
    return NextResponse.json({ ok: true, messages: [] });
  }
}
