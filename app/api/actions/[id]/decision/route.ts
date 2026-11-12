import { NextRequest, NextResponse } from "next/server";
import { authErrorResponse, requireCategory, requireSession } from "@/lib/auth/session";
import { decideAction } from "@/lib/actionService";

export const dynamic = "force-dynamic";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => null);
  if (body?.decision !== "approve" && body?.decision !== "reject") {
    return NextResponse.json({ ok: false, error: "decision must be approve or reject" }, { status: 400 });
  }
  let category: string;
  try {
    category = await requireCategory(typeof body.category === "string" ? body.category : null);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }
  try {
    const session = await requireSession();
    const result = await decideAction({
      actionId: id,
      category,
      decision: body.decision,
      note: typeof body.note === "string" ? body.note.slice(0, 2000) : undefined,
      actor: { id: session.userId, role: session.role, category: session.category, label: session.email },
    });
    return NextResponse.json({ ok: result.state !== "failed", request: result, error: result.state === "failed" ? result.execution_result?.error : undefined });
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: err instanceof Error ? err.message : String(err) }, { status: auth?.status ?? 403 });
  }
}
