// GET /api/fixes/summary?category=X - aggregate fix status counts, for the
// Analytics "Fix progress" section (distinct from the Fix list page, which
// shows full per-fix detail rather than a rollup).
import { NextRequest, NextResponse } from "next/server";
import { getFixes } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const category = req.nextUrl.searchParams.get("category")?.trim() || "cloudinary";
  const fixes = await getFixes(category);

  const byStatus = { open: 0, in_progress: 0, done: 0, ignored: 0 };
  for (const f of fixes) byStatus[f.status]++;

  return NextResponse.json({ ok: true, total: fixes.length, byStatus });
}
