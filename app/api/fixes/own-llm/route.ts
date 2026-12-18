// POST/DELETE /api/fixes/own-llm - lets a client "Connect your own LLM" (Connect
// Tools, and "Put an agent on it" on a fix). Body: { category, provider,
// apiKey, model? } where provider is openai, anthropic or gemini.
// The key is checked with the provider, then stored in the integrations table
// (provider "own_llm", with { provider, model } as its config) - never returned
// to the browser once saved, only used server-side (lib/llm.ts) to run that
// category's chat and fix drafts instead of the platform's shared Claude key.
import { NextRequest, NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { parseOwnLlmConfig, verifyOwnLlmKey } from "@/lib/llm";
import { OWN_LLM_PROVIDERS, isOwnLlmProvider } from "@/lib/ownLlmProviders";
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
  const provider = body?.provider;
  if (!isOwnLlmProvider(provider)) {
    return NextResponse.json({ ok: false, error: "Choose OpenAI, Anthropic or Gemini." }, { status: 400 });
  }
  const requestedModel = typeof body?.model === "string" ? body.model.trim() : "";

  const verified = await verifyOwnLlmKey(provider, apiKey, requestedModel || null);
  if (!verified.ok) {
    return NextResponse.json({ ok: false, error: verified.error }, { status: 400 });
  }

  try {
    const { saveIntegration } = await import("@/lib/supabase");
    const label = OWN_LLM_PROVIDERS[provider].label;
    await saveIntegration(category, "own_llm", apiKey, undefined, verified.model ? `${label} · ${verified.model}` : label, {
      provider,
      model: verified.model,
    });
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
    const own = providers["own_llm"];
    if (!own) return NextResponse.json({ ok: true, connected: false });
    // A saved OpenRouter key no longer works, so it reads as not connected.
    const config = parseOwnLlmConfig(own.config);
    if (!config) return NextResponse.json({ ok: true, connected: false });
    return NextResponse.json({ ok: true, connected: true, provider: config.provider, model: config.model, label: own.account_label });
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
