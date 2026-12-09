// POST /api/usage { path, category? } - the browser reports a page open (IMP-12). Never blocks
// the page: it answers 204 whether or not the row could be stored.
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { recordPageView } from "@/lib/usage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    // An admin looking at a client's view must not count as that client using the app.
    if (!session || session.viewingAs) return new NextResponse(null, { status: 204 });
    const body = await req.json().catch(() => null);
    const path = typeof body?.path === "string" && body.path.startsWith("/") ? body.path : null;
    if (!path || path.startsWith("/api/")) return new NextResponse(null, { status: 204 });
    // Clients are always recorded against their own category, whatever the browser says.
    const category = session.role === "client" ? session.category : typeof body?.category === "string" ? body.category.slice(0, 64) : null;
    await recordPageView({ userId: session.userId, role: session.role, category, path });
  } catch {
    // Usage analytics must never get in the way of using the app.
  }
  return new NextResponse(null, { status: 204 });
}
