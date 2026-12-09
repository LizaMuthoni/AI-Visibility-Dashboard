// POST /api/trigger-refresh - fires a GitHub Actions repository_dispatch
// event so clicking Search on the Agents page kicks off a background agent
// run (Claude + OpenAI) for that category, without blocking the request or
// costing a synchronous LLM call. Requires GH_DISPATCH_TOKEN (a GitHub PAT
// with the "repo" scope) and GH_REPO ("owner/name") in the environment.
import { NextRequest, NextResponse } from "next/server";
import { requireCategory, authErrorResponse, requireSession } from "@/lib/auth/session";
import { requestAction } from "@/lib/actionService";
import { refreshFailedMessage } from "@/lib/githubDispatch";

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
  const result = await requestAction({ category, actionType: "refresh_dispatch", payload: {}, actor: { id: session.userId, role: session.role, category: session.category, label: session.email } });
  if (result.request.state !== "succeeded") {
    const rawError = String(result.request.execution_result?.error ?? "Refresh dispatch failed");
    console.error(`Refresh dispatch failed for ${category}: ${rawError}`);
    // D-02: the client sees a plain message; the team gets the reason.
    const { alertRefreshFailed } = await import("@/lib/refreshAlerts");
    await alertRefreshFailed({ category, stage: "start", reason: rawError, who: session.email || session.userId });
    return NextResponse.json({ ok: false, error: refreshFailedMessage(rawError, session.role) }, { status: 500 });
  }
  return NextResponse.json({ ok: true, category, triggered: true, request: result.request });
}
