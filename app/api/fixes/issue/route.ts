// POST /api/fixes/issue - creates a real GitHub issue from a fix's suggested
// prompt, so the fix list becomes actionable instead of just advisory.
// Body: { category, title, body }.
import { NextRequest, NextResponse } from "next/server";
import { createGithubIssue } from "@/lib/githubDispatch";
import { setFixIssueUrl } from "@/lib/supabase";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const issueBody = typeof body?.body === "string" ? body.body : "";

  if (!title) {
    return NextResponse.json({ ok: false, error: "title is required" }, { status: 400 });
  }

  let category: string;
  try {
    category = await requireCategory(typeof body?.category === "string" ? body.category.trim() : null);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  const result = await createGithubIssue(`[Fix] ${title}`, issueBody, ["geo-visibility"]);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 500 });
  }

  try {
    await setFixIssueUrl(category, title, result.url);
  } catch {
    // Non-fatal - the issue was already created successfully.
  }

  return NextResponse.json({ ok: true, url: result.url });
}
