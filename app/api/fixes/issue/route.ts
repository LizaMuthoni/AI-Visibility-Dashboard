// POST /api/fixes/issue - creates a real GitHub issue from a fix's suggested
// prompt, so the fix list becomes actionable instead of just advisory.
// Body: { category, title, body, draftId? }. When draftId is given, that stored
// draft must belong to the category and have been approved by a person first.
import { NextRequest, NextResponse } from "next/server";
import { setFixIssueUrl, getFixDraft, getFixStatuses } from "@/lib/supabase";
import { findOpenIssueRequest } from "@/lib/actionDuplicates";
import { requireCategory, authErrorResponse, requireSession } from "@/lib/auth/session";
import { requestAction } from "@/lib/actionService";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const issueBody = typeof body?.body === "string" ? body.body : "";

  if (!title) {
    return NextResponse.json({ ok: false, error: "title is required" }, { status: 400 });
  }
  if (body && "repo" in body) {
    return NextResponse.json({ ok: false, error: "Issues are always created in the Agent Squared repository; a repo cannot be chosen." }, { status: 400 });
  }

  let category: string;
  try {
    category = await requireCategory(typeof body?.category === "string" ? body.category.trim() : null);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  let pushBody = issueBody;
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
      pushBody = draft.body;
    } catch (err) {
      return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
    }
  }

  const session = await requireSession();

  // A second click must not open a second issue for the same fix.
  try {
    const existingUrl = (await getFixStatuses(category))[title]?.issue_url;
    if (existingUrl) return NextResponse.json({ ok: true, url: existingUrl, alreadyCreated: true });
    const open = await findOpenIssueRequest(category, title);
    if (open) return NextResponse.json({ ok: true, pendingApproval: true, alreadyRequested: true, request: open }, { status: 202 });
  } catch {
    // Fall through to the action service, which also refuses identical duplicates.
  }

  const result = await requestAction({
    category,
    fixTitle: title,
    actionType: "github_issue",
    payload: { title: `[Fix] ${title}`, body: pushBody, labels: ["geo-visibility"] },
    actor: { id: session.userId, role: session.role, category: session.category, label: session.email },
  });
  if (result.pending) return NextResponse.json({ ok: true, pendingApproval: true, request: result.request }, { status: 202 });
  if (result.request.state !== "succeeded") {
    return NextResponse.json({ ok: false, error: result.request.execution_result?.error ?? "Failed to create issue" }, { status: 500 });
  }
  const issueUrl = String(result.request.external_reference?.url ?? "");

  try {
    await setFixIssueUrl(category, title, issueUrl);
  } catch {
    // Non-fatal - the issue was already created successfully.
  }

  return NextResponse.json({ ok: true, url: issueUrl, request: result.request });
}
