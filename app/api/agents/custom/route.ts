// GET/POST/DELETE /api/agents/custom - "Build Agent" in Context Manager.
// Lets the team configure a custom chat persona (system prompt addition)
// and an optional model override for a category, so that client's Context
// Manager answers use a bespoke voice/model instead of the shared default.
// Stored in the client_agents table (see db/supabase-migration.sql) and read
// by /api/context-manager when answering that category's chat messages.
import { NextRequest, NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";
import { OPENROUTER_MODELS } from "@/lib/openrouter";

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
    return NextResponse.json({ ok: true, agent: null });
  }

  try {
    const { getClientAgent } = await import("@/lib/supabase");
    const agent = await getClientAgent(category);
    return NextResponse.json({ ok: true, agent });
  } catch {
    return NextResponse.json({ ok: true, agent: null });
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

  const name = typeof body?.name === "string" && body.name.trim() ? body.name.trim() : "Custom agent";
  const persona = typeof body?.persona === "string" ? body.persona.trim() : "";
  const model = typeof body?.model === "string" && body.model.trim() ? body.model.trim() : null;
  if (!persona) {
    return NextResponse.json({ ok: false, error: "persona is required" }, { status: 400 });
  }
  if (model && !(model in OPENROUTER_MODELS)) {
    return NextResponse.json({ ok: false, error: "Unknown model" }, { status: 400 });
  }

  try {
    const { saveClientAgent } = await import("@/lib/supabase");
    await saveClientAgent(category, name, persona, model);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  let category: string;
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  if (!getEnv("SUPABASE_URL") || !getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
    return NextResponse.json({ ok: true });
  }

  try {
    const { deleteClientAgent } = await import("@/lib/supabase");
    await deleteClientAgent(category);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
