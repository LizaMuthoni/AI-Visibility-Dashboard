// POST/DELETE /api/fixes/own-llm - lets a client "Connect your own LLM" for
// the "Put an agent on it" flow. Stores the pasted OpenRouter API key via
// the existing integrations table (provider "own_llm") - never returned to
// the browser once saved, only used server-side by /api/fixes/draft and
// /api/context-manager to run that category's agent calls on the client's
// own key instead of the platform's shared OPENROUTER_API_KEY.
import { NextRequest, NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

  const apiKey = typeof body?.apiKey === "string" ? body.apiKey.trim() : "";
  if (!apiKey) {
    return NextResponse.json({ ok: false, error: "apiKey is required" }, { status: 400 });
  }

  try {
    const { saveIntegration } = await import("@/lib/supabase");
    await saveIntegration(category, "own_llm", apiKey, undefined, "OpenRouter");
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  let category: string;
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  if (!getEnv("SUPABASE_URL") || !getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
    return NextResponse.json({ ok: true, connected: false });
  }

  try {
    const { listConnectedProviders } = await import("@/lib/supabase");
    const providers = await listConnectedProviders(category);
    return NextResponse.json({ ok: true, connected: !!providers["own_llm"] });
  } catch {
    return NextResponse.json({ ok: true, connected: false });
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
    const { deleteIntegration } = await import("@/lib/supabase");
    await deleteIntegration(category, "own_llm");
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
