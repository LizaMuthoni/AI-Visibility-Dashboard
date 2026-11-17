// POST /api/fixes/issue - creates a real GitHub issue from a fix's suggested
// prompt, so the fix list becomes actionable instead of just advisory.
// Body: { category, title, body, draftId? }. When draftId is given, that stored
// draft must belong to the category and have been approved by a person first.
import { NextRequest, NextResponse } from "next/server";
import { createGithubIssue } from "@/lib/githubDispatch";
import { setFixIssueUrl, getFixDraft } from "@/lib/supabase";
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

  const draftId = Number(body?.draftId);
  if (body?.draftId !== undefined && body?.draftId !== null) {
    if (!Number.isInteger(draftId) || draftId <= 0) {
      return NextResponse.json({ ok: false, error: "Invalid draftId" }, { status: 400 });
    }
    try {
      const draft = await getFixDraft(draftId);
      if (!draft || draft.category !== category) {
        return NextResponse.json({ ok: false, error: "Draft not found" }, { status: 404 });
      }
      if (!draft.approved_at) {
        return NextResponse.json({ ok: false, error: "Approve the draft before pushing it." }, { status: 409 });
      }
      // Push exactly the approved text, not whatever the client sent.
      body.body = draft.body;
    } catch (err) {
      return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
    }
  }

  const result = await createGithubIssue(`[Fix] ${title}`, typeof body?.body === "string" ? body.body : issueBody, ["geo-visibility"]);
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
