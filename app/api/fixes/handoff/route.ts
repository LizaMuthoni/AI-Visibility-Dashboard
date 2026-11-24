// POST /api/fixes/handoff - the handoff package was copied for the customer's own
// LLM or coding agent. Records the own_llm route attempt and moves the fix to
// "handoff sent" (never backwards if work already progressed).
// Body: { category, fixId | fixTitle }
import { NextRequest, NextResponse } from "next/server";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";
import { advanceFixChangeState, setFixExecutionRoute } from "@/lib/supabase";
import { resolveFixTitle } from "@/lib/queries";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  let category: string;
  try {
    category = await requireCategory(typeof body?.category === "string" ? body.category.trim() : null);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  const fixTitle = await resolveFixTitle(category, {
    fixId: typeof body?.fixId === "string" ? body.fixId : null,
    fixTitle: typeof body?.fixTitle === "string" ? body.fixTitle : null,
  });
  if (!fixTitle) return NextResponse.json({ ok: false, error: "Fix not found" }, { status: 404 });

  try {
    await setFixExecutionRoute(category, fixTitle, "own_llm");
    await advanceFixChangeState(category, fixTitle, "handoff_sent", { handoff: "copied" });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
