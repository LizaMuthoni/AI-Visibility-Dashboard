// GET /api/context-manager/sessions?category=X - lists recent Context
// Manager chat sessions for a category (the "Recent" section of the harness).
import { NextRequest, NextResponse } from "next/server";
import { getEnv } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const category = req.nextUrl.searchParams.get("category");
  if (!category) {
    return NextResponse.json({ ok: false, error: "category is required" }, { status: 400 });
  }

  if (!getEnv("SUPABASE_URL") || !getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
    return NextResponse.json({ ok: true, sessions: [], stats: { total: 0, thisWeek: 0, mostActive: null } });
  }

  try {
    const { listChatSessions } = await import("@/lib/supabase");
    const sessions = await listChatSessions(category);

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
