import { NextRequest, NextResponse } from "next/server";
import { authErrorResponse, requireCategory } from "@/lib/auth/session";
import { getCategoryRuns } from "@/lib/run-store";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  let category: string;
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  try {
    const runs = await getCategoryRuns(category);
    return NextResponse.json({ ok: true, runs });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}