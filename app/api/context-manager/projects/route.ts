// GET/POST /api/context-manager/projects?category=X - the harness's
// "Projects" section. Empty until the user explicitly creates one.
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
    return NextResponse.json({ ok: true, projects: [] });
  }
  try {
    const { listProjects } = await import("@/lib/supabase");
    const projects = await listProjects(category);
    return NextResponse.json({ ok: true, projects });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  if (!getEnv("SUPABASE_URL") || !getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
    return NextResponse.json(
      { ok: false, error: "Supabase is not configured on the server." },
      { status: 500 }
    );
  }

  let name = "";
  let requestedCategory: string | null = null;
  try {
    const body = await req.json();
    requestedCategory = typeof body?.category === "string" ? body.category.trim() : "";
    name = typeof body?.name === "string" ? body.name.trim() : "";
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request body" }, { status: 400 });
  }

  let category: string;
  try {
    category = await requireCategory(requestedCategory);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  if (!name) {
    return NextResponse.json({ ok: false, error: "name is required" }, { status: 400 });
  }

  try {
    const { createProject } = await import("@/lib/supabase");
    const project = await createProject(category, name.slice(0, 80));
    return NextResponse.json({ ok: true, project });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
