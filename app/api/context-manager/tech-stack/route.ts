// GET /api/context-manager/tech-stack - data-driven "recommended stack"
// list: for each vertical, the entity AI coding agents picked first most
// often (same ranking Competitors/Overview use), no LLM call involved.
import { NextRequest, NextResponse } from "next/server";
import { getTechStack } from "@/lib/metrics";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";
import { currentGroup } from "@/lib/agentGroupServer";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  let category: string;
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }
  const stacks = await getTechStack(category, await currentGroup());
  return NextResponse.json({ ok: true, stacks });
}
