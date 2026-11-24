// GET/POST /api/context-manager/preferences?category=X - cross-session
// "memory" (tone, priority competitors, notes) that every Context Manager
// answer for this category takes into account - see lib/supabase.ts's
// getCategoryPreferences/saveCategoryPreferences and db/supabase-migration.sql.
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
    return NextResponse.json({ ok: true, preferences: null });
  }

  try {
    const { getCategoryPreferences } = await import("@/lib/supabase");
    const preferences = await getCategoryPreferences(category);
    return NextResponse.json({ ok: true, preferences });
  } catch {
    return NextResponse.json({ ok: true, preferences: null });
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);

  let category: string;
  try {
    category = await requireCategory(typeof body?.category === "string" ? body.category : null);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  if (!getEnv("SUPABASE_URL") || !getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
    return NextResponse.json({ ok: false, error: "Not configured on the server." }, { status: 500 });
  }

  const tone = typeof body?.tone === "string" ? body.tone.trim().slice(0, 200) : undefined;
  const priorityCompetitors = typeof body?.priorityCompetitors === "string" ? body.priorityCompetitors.trim().slice(0, 300) : undefined;
  const notes = typeof body?.notes === "string" ? body.notes.trim().slice(0, 1000) : undefined;
  const publishingConstraints =
    typeof body?.publishingConstraints === "string" ? body.publishingConstraints.trim().slice(0, 1000) : undefined;
  const approvalMode = body?.approvalMode === "agentsq_team" ? "agentsq_team" : body?.approvalMode === "customer" ? "customer" : undefined;

  try {
    const { saveCategoryPreferences } = await import("@/lib/supabase");
    await saveCategoryPreferences(category, { tone, priorityCompetitors, notes, publishingConstraints, approvalMode });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
