// POST /api/trigger-refresh - fires a GitHub Actions repository_dispatch
// event so clicking Search on the Agents page kicks off a background agent
// run (Claude + OpenAI) for that category, without blocking the request or
// costing a synchronous LLM call. Requires GH_DISPATCH_TOKEN (a GitHub PAT
// with the "repo" scope) and GH_REPO ("owner/name") in the environment.
import { NextRequest, NextResponse } from "next/server";
import { requireCategory, authErrorResponse, requireSession } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let requestedCategory: string | null = null;
  try {
    const body = await req.json();
    requestedCategory = typeof body?.category === "string" ? body.category.trim() : "";
  } catch {
    requestedCategory = req.nextUrl.searchParams.get("category");
  }

  let category: string;
  try {
    category = await requireCategory(requestedCategory);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  const session = await requireSession();
  const { startRefresh } = await import("@/lib/refreshAlerts");
  const result = await startRefresh(category, { id: session.userId, role: session.role, category: session.category, label: session.email });
  if (!result.ok) return NextResponse.json({ ok: false, error: result.error }, { status: 500 });
  if (result.alreadyRunning) return NextResponse.json({ ok: true, category, alreadyRunning: true, message: result.message });
  return NextResponse.json({ ok: true, category, triggered: true, request: result.request });
}
