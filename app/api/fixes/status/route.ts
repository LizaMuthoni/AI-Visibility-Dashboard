// PATCH /api/fixes/status - mark a fix as open/in_progress/done/ignored.
// Body: { category, fixTitle, status }.
import { NextRequest, NextResponse } from "next/server";
import { setFixStatus, type FixStatus } from "@/lib/supabase";

export const dynamic = "force-dynamic";

const VALID: FixStatus[] = ["open", "in_progress", "done", "ignored"];

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const category = typeof body?.category === "string" ? body.category.trim() : "";
  const fixTitle = typeof body?.fixTitle === "string" ? body.fixTitle.trim() : "";
  const status = body?.status as FixStatus;

  if (!category || !fixTitle || !VALID.includes(status)) {
    return NextResponse.json({ ok: false, error: "category, fixTitle, and a valid status are required" }, { status: 400 });
  }

  try {
    await setFixStatus(category, fixTitle, status);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
