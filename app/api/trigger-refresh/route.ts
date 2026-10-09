// POST /api/trigger-refresh - fires a GitHub Actions repository_dispatch
// event so clicking Search on the Agents page kicks off a background agent
// run (Claude + OpenAI) for that category, without blocking the request or
// costing a synchronous LLM call. Requires GH_DISPATCH_TOKEN (a GitHub PAT
// with the "repo" scope) and GH_REPO ("owner/name") in the environment.
import { NextRequest, NextResponse } from "next/server";
import { dispatchRefreshWorkflow } from "@/lib/githubDispatch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let category = "";
  try {
    const body = await req.json();
    category = typeof body?.category === "string" ? body.category.trim() : "";
  } catch {
    category = req.nextUrl.searchParams.get("category") || "";
  }

  if (!category) {
    return NextResponse.json({ ok: false, error: "category is required" }, { status: 400 });
  }

  const result = await dispatchRefreshWorkflow(category);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 500 });
  }
  return NextResponse.json({ ok: true, category, triggered: true });
}
