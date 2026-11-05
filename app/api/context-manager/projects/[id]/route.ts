// GET /api/context-manager/projects/[id] - a project's detail view: its
// name plus every chat session filed under it (see chat_sessions.project_id)
// so a client can click into a project and continue/review its conversations.
import { NextRequest, NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { requireSession, resolveCategory, authErrorResponse } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  let session;
  try {
    session = await requireSession();
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  if (!getEnv("SUPABASE_URL") || !getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
    return NextResponse.json({ ok: false, error: "Not configured on the server." }, { status: 500 });
  }

  try {
    const { getProject, getProjectSessions } = await import("@/lib/supabase");
    const project = await getProject(id);
    if (!project) {
      return NextResponse.json({ ok: false, error: "Project not found" }, { status: 404 });
    }

    // A client can only open a project that belongs to their own category -
    // resolveCategory() always clamps a client to session.category, so if
    // that doesn't match the project's actual category, deny it.
    if (resolveCategory(session, project.category) !== project.category) {
      return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });
    }

    const sessions = await getProjectSessions(id);
    return NextResponse.json({ ok: true, project, sessions });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
