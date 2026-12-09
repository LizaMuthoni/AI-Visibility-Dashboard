// GET /api/notifications/settings?category= - the client login's fix
// notification settings (IMP-08), with who gets them by default.
// PUT /api/notifications/settings - { category, mode, emails, slack }:
// mode is "immediate", "daily" (digest) or "off"; emails is a typed list of
// addresses, empty for the people invited to the login.
import { NextRequest, NextResponse } from "next/server";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";
import { getNotifySettings, invitedEmails, saveNotifySettings } from "@/lib/fixNotify";
import { NOTIFY_MODES, parseNotifyEmails, type NotifyMode } from "@/lib/fixNotifications";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function categoryFrom(value: unknown): Promise<string | NextResponse> {
  try {
    return await requireCategory(typeof value === "string" ? value : null);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }
}

export async function GET(req: NextRequest) {
  const category = await categoryFrom(req.nextUrl.searchParams.get("category"));
  if (category instanceof NextResponse) return category;
  try {
    const [settings, invited] = await Promise.all([getNotifySettings(category), invitedEmails(category)]);
    return NextResponse.json({ ok: true, settings, invited });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const category = await categoryFrom(body?.category);
  if (category instanceof NextResponse) return category;

  const mode = body?.mode as NotifyMode;
  if (!NOTIFY_MODES.includes(mode)) {
    return NextResponse.json({ ok: false, error: "mode must be immediate, daily or off." }, { status: 400 });
  }
  const { emails, error } = parseNotifyEmails(typeof body?.emails === "string" ? body.emails : "");
  if (error) return NextResponse.json({ ok: false, error }, { status: 400 });

  try {
    const settings = { mode, emails, slack: body?.slack !== false };
    await saveNotifySettings(category, settings);
    return NextResponse.json({ ok: true, settings });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
