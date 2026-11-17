import { NextRequest, NextResponse } from "next/server";
import { authErrorResponse, requireCategory, requireSession } from "@/lib/auth/session";
import { rollbackAction } from "@/lib/actionService";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => null);
  let category: string;
  try {
    category = await requireCategory(typeof body?.category === "string" ? body.category : null);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }
  try {
    const session = await requireSession();
    const result = await rollbackAction({
      actionId: id,
      category,
      actor: { id: session.userId, role: session.role, category: session.category, label: session.email },
      confirmManual: body?.confirmManual === true,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: err instanceof Error ? err.message : String(err) }, { status: auth?.status ?? 403 });
  }
}
