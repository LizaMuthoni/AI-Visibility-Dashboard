// GET/POST/PATCH/DELETE /api/agents/custom - "Build Agent" in Context
// Manager. Lets a client configure multiple named custom chat personas
// (system prompt addition + optional model override) per category, each
// with its own resumable chat history (chat_sessions.agent_id). Stored in
// the client_agents table (see db/supabase-migration.sql) and read by
// /api/context-manager when answering messages sent "as" a given agent.
import { NextRequest, NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { requireCategory, authErrorResponse, getSession, resolveAllowedAgents } from "@/lib/auth/session";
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
    return NextResponse.json({ ok: true, agents: [] });
  }

  try {
    const { listClientAgents } = await import("@/lib/supabase");
    const agents = await listClientAgents(category);
    return NextResponse.json({ ok: true, agents });
  } catch {
    return NextResponse.json({ ok: true, agents: [] });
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
  if (model) {
    const session = await getSession();
    const allowed = session ? resolveAllowedAgents(session) : [];
    if (!allowed.includes(model)) {
      return NextResponse.json({ ok: false, error: "That model isn't granted to this account yet." }, { status: 403 });
    }
  }

  try {
    const { createClientAgent } = await import("@/lib/supabase");
    const agent = await createClientAgent(category, name, persona, model);
    return NextResponse.json({ ok: true, agent });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => null);

  try {
    await requireCategory(typeof body?.category === "string" ? body.category : null);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  const id = typeof body?.id === "string" ? body.id : null;
  if (!id) return NextResponse.json({ ok: false, error: "id is required" }, { status: 400 });

  const name = typeof body?.name === "string" && body.name.trim() ? body.name.trim() : "Custom agent";
  const persona = typeof body?.persona === "string" ? body.persona.trim() : "";
  const model = typeof body?.model === "string" && body.model.trim() ? body.model.trim() : null;
  if (!persona) {
    return NextResponse.json({ ok: false, error: "persona is required" }, { status: 400 });
  }
  if (model && !(model in OPENROUTER_MODELS)) {
    return NextResponse.json({ ok: false, error: "Unknown model" }, { status: 400 });
  }
  if (model) {
    const session = await getSession();
    const allowed = session ? resolveAllowedAgents(session) : [];
    if (!allowed.includes(model)) {
      return NextResponse.json({ ok: false, error: "That model isn't granted to this account yet." }, { status: 403 });
    }
  }

  try {
    const { updateClientAgent } = await import("@/lib/supabase");
    await updateClientAgent(id, name, persona, model);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    await requireCategory(req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ ok: false, error: "id is required" }, { status: 400 });

  if (!getEnv("SUPABASE_URL") || !getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
    return NextResponse.json({ ok: true });
  }

  try {
    const { deleteClientAgent } = await import("@/lib/supabase");
    await deleteClientAgent(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

