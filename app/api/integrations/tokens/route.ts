import { NextRequest, NextResponse } from "next/server";
import { requireCategory, requireSession, authErrorResponse } from "@/lib/auth/session";
import { tokensVisibleTo } from "@/lib/integrations";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  let category: string;
  let viewer: { role: string; userId: string };
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
    viewer = await requireSession();
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }
  try {
    const { listIssuedTokens } = await import("@/lib/supabase");
    return NextResponse.json({ ok: true, tokens: tokensVisibleTo(await listIssuedTokens(category), viewer) });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const tokenId = typeof body?.tokenId === "string" ? body.tokenId : "";
  if (!tokenId) return NextResponse.json({ ok: false, error: "tokenId is required" }, { status: 400 });

  let category: string;
  try {
    category = await requireCategory(typeof body?.category === "string" ? body.category : null);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  try {
    const { revokeIssuedToken } = await import("@/lib/supabase");
    await revokeIssuedToken(category, tokenId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}