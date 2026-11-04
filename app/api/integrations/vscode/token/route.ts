// POST /api/integrations/vscode/token - "Connect tools" -> VS Code.
// Generates a personal access token scoped to this category, shown once,
// which can be used to call /api/context-manager with
// `Authorization: Bearer <token>` from VS Code's REST client/Thunder
// Client extensions (or curl) - no external app registration needed,
// unlike the OAuth providers. Revoking reuses the generic
// /api/integrations/vscode/disconnect route (works for any provider).
import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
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

  const token = `asq_${randomBytes(24).toString("hex")}`;

  try {
    const { saveIntegration } = await import("@/lib/supabase");
    await saveIntegration(category, "vscode", token);
    return NextResponse.json({ ok: true, token });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
