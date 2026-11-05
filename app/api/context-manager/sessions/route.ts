// GET /api/context-manager/sessions?category=X - lists recent Context
// Manager chat sessions for a category (the "Recent" section of the harness).
import { NextRequest, NextResponse } from "next/server";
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

  if (!getEnv("SUPABASE_URL") || !getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
    return NextResponse.json({ ok: true, sessions: [], stats: { total: 0, thisWeek: 0, mostActive: null } });
  }

  try {
    const { listChatSessions } = await import("@/lib/supabase");
    const agentId = req.nextUrl.searchParams.get("agentId") || undefined;
    const projectId = req.nextUrl.searchParams.get("projectId") || undefined;
    const filter = agentId || projectId ? { agentId, projectId } : undefined;
    const sessions = await listChatSessions(category, 20, filter);

    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const thisWeek = sessions.filter((s) => new Date(s.updated_at as string).getTime() >= weekAgo).length;
    const stats = {
      total: sessions.length,
      thisWeek,
      mostActive: sessions[0]?.title ?? null,
    };

    return NextResponse.json({ ok: true, sessions, stats });
  } catch (err) {
    // Most likely the chat_sessions table hasn't been created yet (see
    // db/supabase-migration.sql) - degrade to "no history" instead of a 500.
    console.warn("Failed to list chat sessions:", err instanceof Error ? err.message : err);
    return NextResponse.json({ ok: true, sessions: [], stats: { total: 0, thisWeek: 0, mostActive: null } });
  }
}
