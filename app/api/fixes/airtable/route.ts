// POST/GET/DELETE /api/fixes/airtable - lets a client connect an Airtable
// base for "Export to Airtable" (chat command center + Connect Tools
// panel). Stores the Personal Access Token as the integration's access
// token and the base id as its account_label - no OAuth app needed, unlike
// Google Sheets, since Airtable PATs are user-generated directly.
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
  const baseId = typeof body?.baseId === "string" ? body.baseId.trim() : "";
  if (!apiKey || !baseId) {
    return NextResponse.json({ ok: false, error: "apiKey (Personal Access Token) and baseId are required" }, { status: 400 });
  }

  try {
    const { saveIntegration } = await import("@/lib/supabase");
    await saveIntegration(category, "airtable", apiKey, undefined, baseId);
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
    return NextResponse.json({ ok: true, connected: !!providers["airtable"] });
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
    await deleteIntegration(category, "airtable");
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
