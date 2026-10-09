// GET/POST /api/context-manager/projects?category=X - the harness's
// "Projects" section. Empty until the user explicitly creates one.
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

  let category = "";
  let name = "";
  try {
    const body = await req.json();
    category = typeof body?.category === "string" ? body.category.trim() : "";
    name = typeof body?.name === "string" ? body.name.trim() : "";
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request body" }, { status: 400 });
  }

  if (!category || !name) {
    return NextResponse.json({ ok: false, error: "category and name are required" }, { status: 400 });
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
