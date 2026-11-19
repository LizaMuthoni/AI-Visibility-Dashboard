// GET /api/fixes/export?category=&fixTitle= - the handoff package for working a
// fix in the customer's own LLM or local coding agent: evidence, intended
// change, customer context, completion criteria and the fix reference.
import { NextRequest, NextResponse } from "next/server";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";
import { buildFixHandoff } from "@/lib/fixHandoff";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const fixTitle = req.nextUrl.searchParams.get("fixTitle")?.trim() ?? "";
  if (!fixTitle) return NextResponse.json({ ok: false, error: "fixTitle is required" }, { status: 400 });

  let category: string;
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  try {
    const handoff = await buildFixHandoff(category, fixTitle);
    if (!handoff) return NextResponse.json({ ok: false, error: "Fix not found" }, { status: 404 });
    return NextResponse.json({ ok: true, ...handoff });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
