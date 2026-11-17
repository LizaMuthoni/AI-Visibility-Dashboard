import { NextRequest, NextResponse } from "next/server";
import { authErrorResponse, requireCategory } from "@/lib/auth/session";
import { compareCategoryRuns } from "@/lib/run-store";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const baseline = req.nextUrl.searchParams.get("baseline")?.trim() ?? "";
  const compared = req.nextUrl.searchParams.get("compared")?.trim() ?? "";
  if (!baseline || !compared || baseline === compared) {
    return NextResponse.json({ ok: false, error: "Distinct baseline and compared run IDs are required" }, { status: 400 });
  }

  let category: string;
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  try {
    const result = await compareCategoryRuns(category, baseline, compared);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: /must exist/.test(message) ? 404 : 409 });
  }
}