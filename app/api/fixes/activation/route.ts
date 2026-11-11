// GET /api/fixes/activation?category=&fixTitle= - list activation team
// tickets for a fix (or every ticket in the category if fixTitle is
// omitted, for an admin/team overview). Tickets are created via
// /api/fixes/request-help - this route only reads them.
import { NextResponse } from "next/server";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";
import { listActivationRequests } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const fixTitle = url.searchParams.get("fixTitle")?.trim() || undefined;

  let category: string;
  try {
    category = await requireCategory(url.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  try {
    const requests = await listActivationRequests(category, fixTitle);
    return NextResponse.json({ ok: true, requests });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
