// POST /api/fixes/draft - has an LLM draft the actual replacement content
// for a fix (copy, comparison table, etc.) so "get the agent working on it"
// produces something concrete to paste, not just a vague dispatch.
// The draft takes the customer's saved tone / publishing constraints into
// account and is stored as a reviewable version (lib/fixDraft.ts).
import { NextRequest, NextResponse } from "next/server";
import { requireSession, resolveCategory, authErrorResponse } from "@/lib/auth/session";
import { generateFixDraft } from "@/lib/fixDraft";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);

  let category: string;
  let createdBy: string | undefined;
  let byTeam = false;
  try {
    const session = await requireSession();
    category = resolveCategory(session, typeof body?.category === "string" ? body.category : null);
    createdBy = session.email || undefined;
    byTeam = session.role !== "client";
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  const brand = typeof body?.brand === "string" ? body.brand : "the brand";
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const action = typeof body?.action === "string" ? body.action.trim() : "";
  const why = typeof body?.why === "string" ? body.why.trim() : "";
  const sources = Array.isArray(body?.sources) ? body.sources : [];
  const surfaceTag = typeof body?.surfaceTag === "string" ? body.surfaceTag : null;
  const previousDraft = typeof body?.previousDraft === "string" ? body.previousDraft.trim() : "";
  const feedback = typeof body?.feedback === "string" ? body.feedback.trim() : "";

  if (!title || !action) {
    return NextResponse.json({ ok: false, error: "title and action are required" }, { status: 400 });
  }

  try {
    const { draft, stored, contextApplied, formatNotes } = await generateFixDraft({
      category,
      brand,
      title,
      action,
      why,
      sources,
      surfaceTag,
      previousDraft: previousDraft || undefined,
      feedback: feedback || undefined,
      route: "agent",
      createdBy,
      notifyClient: byTeam,
    });
    return NextResponse.json({ ok: true, draft, stored, contextApplied, formatNotes });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}