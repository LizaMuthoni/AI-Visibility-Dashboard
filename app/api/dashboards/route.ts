// GET/POST/DELETE /api/dashboards - saved "pins" for the Analytics
// Dashboards section. GET lists pins (all categories for admin, only the
// caller's own category for a client), POST creates one, DELETE removes one
// by id (a client can only remove a pin that belongs to their category).
import { NextRequest, NextResponse } from "next/server";
import { listDashboardPins, createDashboardPin, deleteDashboardPin, getDashboardPinCategory } from "@/lib/supabase";
import { requireSession, requireCategory, authErrorResponse } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireSession();
    const pins = await listDashboardPins(session.role === "client" ? session.category ?? undefined : undefined);
    return NextResponse.json({ ok: true, pins });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return NextResponse.json(auth.body, { status: auth.status });
    console.warn("Failed to list dashboard pins:", err instanceof Error ? err.message : err);
    return NextResponse.json({ ok: true, pins: [] });
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const label = typeof body?.label === "string" ? body.label.trim() : "";
  if (!label) {
    return NextResponse.json({ ok: false, error: "label is required" }, { status: 400 });
  }
  try {
    const category = await requireCategory(typeof body?.category === "string" ? body.category.trim() : null);
    const pin = await createDashboardPin(category, label);
    return NextResponse.json({ ok: true, pin });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return NextResponse.json(auth.body, { status: auth.status });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ ok: false, error: "id is required" }, { status: 400 });
  }
  try {
    const session = await requireSession();
    if (session.role === "client") {
      const owner = await getDashboardPinCategory(id);
      if (owner && owner !== session.category) {
        return NextResponse.json({ ok: false, error: "Not found." }, { status: 404 });
      }
    }
    await deleteDashboardPin(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return NextResponse.json(auth.body, { status: auth.status });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
