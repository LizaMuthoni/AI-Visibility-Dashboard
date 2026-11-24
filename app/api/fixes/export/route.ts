// GET /api/fixes/export?category=&fixTitle= - the handoff package for working a
// fix in the customer's own LLM or local coding agent: evidence, intended
// change, customer context, completion criteria and the fix reference.
import { NextRequest, NextResponse } from "next/server";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";
import { buildFixHandoff } from "@/lib/fixHandoff";
import { resolveFixTitle } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const fixId = req.nextUrl.searchParams.get("fixId");
  const requestedTitle = req.nextUrl.searchParams.get("fixTitle")?.trim() ?? "";
  if (!fixId && !requestedTitle) return NextResponse.json({ ok: false, error: "fixId or fixTitle is required" }, { status: 400 });

  let category: string;
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  try {
    const fixTitle = await resolveFixTitle(category, { fixId, fixTitle: requestedTitle });
    const handoff = fixTitle ? await buildFixHandoff(category, fixTitle) : null;
    if (!handoff) return NextResponse.json({ ok: false, error: "Fix not found" }, { status: 404 });
    return NextResponse.json({ ok: true, ...handoff });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
