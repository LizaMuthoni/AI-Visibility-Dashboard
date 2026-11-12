import { NextRequest, NextResponse } from "next/server";
import { AuthError, authErrorResponse, requireCategory, requireSession } from "@/lib/auth/session";
import { getIssuedToken } from "@/lib/supabase";
import { listActionRequests, requestAction } from "@/lib/actionService";
import type { ActionActor } from "@/lib/actionAudit";

export const dynamic = "force-dynamic";

async function actorAndCategory(req: NextRequest, requested: string | null) {
  const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (bearer) {
    const issued = await getIssuedToken("mcp", bearer) ?? await getIssuedToken("vscode", bearer);
    if (!issued) throw new AuthError(401, "Invalid or expired assistant token.");
    const actor: ActionActor = { id: issued.tokenId, role: "assistant", category: issued.category, label: "Assistant token" };
    return { category: issued.category, actor, assistant: true };
  }
  const session = await requireSession();
  const category = await requireCategory(requested);
  return {
    category,
    actor: { id: session.userId, role: session.role, category: session.category, label: session.email } satisfies ActionActor,
    assistant: false,
  };
}

export async function GET(req: NextRequest) {
  let category: string;
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }
  try {
    const requests = await listActionRequests(category, req.nextUrl.searchParams.get("fixTitle") ?? undefined);
    const session = await requireSession();
    return NextResponse.json({ ok: true, requests, viewer: { id: session.userId, role: session.role, category: session.category } });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const actionType = typeof body?.actionType === "string" ? body.actionType : "";
  if (!actionType || !body?.payload || typeof body.payload !== "object" || Array.isArray(body.payload)) {
    return NextResponse.json({ ok: false, error: "actionType and an object payload are required" }, { status: 400 });
  }
  try {
    const resolved = await actorAndCategory(req, typeof body.category === "string" ? body.category : null);
    const result = await requestAction({
      category: resolved.category,
      fixTitle: typeof body.fixTitle === "string" ? body.fixTitle : null,
      actionType,
      payload: body.payload as Record<string, unknown>,
      actor: resolved.actor,
      forceApproval: resolved.assistant,
    });
    return NextResponse.json({ ok: true, ...result }, { status: result.request.state === "failed" ? 422 : result.pending ? 202 : 200 });
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: err instanceof Error ? err.message : String(err) }, { status: auth?.status ?? 400 });
  }
}
