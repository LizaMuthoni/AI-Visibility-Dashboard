// POST /api/integrations/mcp/token - "Connect tools" -> MCP. Generates a
// personal access token scoped to this category, shown once, used as
// `Authorization: Bearer <token>` by a client's own Claude Desktop/
// Claude.ai/ChatGPT connector/Cursor when calling /api/mcp - the reverse
// of "AgentSq Sandbox" (lets their own LLM pull Agent Squared data in,
// instead of pushing a prompt out to their LLM). Mirrors
// /api/integrations/vscode/token exactly, just a different provider id so
// the two tokens can be revoked independently.
import { NextRequest, NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { requireCategory, authErrorResponse, requireSession } from "@/lib/auth/session";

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

  const tokenBytes = crypto.getRandomValues(new Uint8Array(24));
  const token = `asq_${Array.from(tokenBytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;

  try {
    const [session, supabaseModule] = await Promise.all([requireSession(), import("@/lib/supabase")]);
    const issued = await supabaseModule.createIssuedToken(category, "mcp", token, session.userId);
    return NextResponse.json({ ok: true, token, ...issued });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
