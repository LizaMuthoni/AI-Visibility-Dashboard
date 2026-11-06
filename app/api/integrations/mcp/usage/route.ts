// GET /api/integrations/mcp/usage?category=X - the client-facing "Recent
// activity" list for AgentSq Plugin: what their own Claude/ChatGPT has
// actually called, as a truncated tool-name + preview (never the full LLM
// answer) - see lib/supabase.ts's getRecentMcpUsage for the privacy
// reasoning. Shown on the category's own Plugin page, not just to admins.
import { NextRequest, NextResponse } from "next/server";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";
import { getRecentMcpUsage } from "@/lib/supabase";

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

  try {
    const usage = await getRecentMcpUsage(category, 10);
    return NextResponse.json({ ok: true, usage });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
