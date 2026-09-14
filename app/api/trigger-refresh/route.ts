// POST /api/trigger-refresh - fires a GitHub Actions repository_dispatch
// event so clicking Search on the Agents page kicks off a background agent
// run (Claude + OpenAI) for that category, without blocking the request or
// costing a synchronous LLM call. Requires GH_DISPATCH_TOKEN (a GitHub PAT
// with the "repo" scope) and GH_REPO ("owner/name") in the environment.
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const token = process.env.GH_DISPATCH_TOKEN;
  const repo = process.env.GH_REPO || "LizaMuthoni/AI-Visibility-Dashboard";

  if (!token) {
    return NextResponse.json(
      { ok: false, error: "GH_DISPATCH_TOKEN is not configured on the server." },
      { status: 500 }
    );
  }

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

  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/dispatches`, {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify({
        event_type: "refresh-category",
        client_payload: { category },
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return NextResponse.json(
        { ok: false, error: `GitHub API returned ${res.status}: ${text}` },
        { status: 502 }
      );
    }

    return NextResponse.json({ ok: true, category, triggered: true });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
