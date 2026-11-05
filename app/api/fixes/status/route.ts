// PATCH /api/fixes/status - mark a fix as open/in_progress/done/ignored.
// Body: { category, fixTitle, status, note? }. A note is required when
// moving to in_progress or done (see components/FixDetailPanel.tsx) -
// enforced here too, not just client-side.
import { NextRequest, NextResponse } from "next/server";
import { setFixStatus, type FixStatus } from "@/lib/supabase";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

const VALID: FixStatus[] = ["open", "in_progress", "done", "ignored"];
const NOTE_REQUIRED: FixStatus[] = ["in_progress", "done"];

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const fixTitle = typeof body?.fixTitle === "string" ? body.fixTitle.trim() : "";
  const status = body?.status as FixStatus;
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, 500) : "";

  if (!fixTitle || !VALID.includes(status)) {
    return NextResponse.json({ ok: false, error: "fixTitle and a valid status are required" }, { status: 400 });
  }
  if (NOTE_REQUIRED.includes(status) && !note) {
    return NextResponse.json({ ok: false, error: "A short note is required for this status change" }, { status: 400 });
  }

  let category: string;
  try {
    category = await requireCategory(typeof body?.category === "string" ? body.category.trim() : null);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  try {
    await setFixStatus(category, fixTitle, status, note || undefined);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
