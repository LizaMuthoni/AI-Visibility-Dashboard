// GET/POST/DELETE /api/dashboards - saved "pins" for the Analytics
// Dashboards section. GET lists all pins (across categories), POST creates
// one, DELETE removes one by id.
import { NextRequest, NextResponse } from "next/server";
import { listDashboardPins, createDashboardPin, deleteDashboardPin } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const pins = await listDashboardPins();
    return NextResponse.json({ ok: true, pins });
  } catch (err) {
    console.warn("Failed to list dashboard pins:", err instanceof Error ? err.message : err);
    return NextResponse.json({ ok: true, pins: [] });
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const category = typeof body?.category === "string" ? body.category.trim() : "";
  const label = typeof body?.label === "string" ? body.label.trim() : "";
  if (!category || !label) {
    return NextResponse.json({ ok: false, error: "category and label are required" }, { status: 400 });
  }
  try {
    const pin = await createDashboardPin(category, label);
    return NextResponse.json({ ok: true, pin });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ ok: false, error: "id is required" }, { status: 400 });
  }
  try {
    await deleteDashboardPin(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
