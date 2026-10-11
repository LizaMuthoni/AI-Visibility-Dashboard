// GET /api/context-manager/tech-stack - data-driven "recommended stack"
// list: for each vertical, the entity AI coding agents picked first most
// often (same ranking Competitors/Overview use), no LLM call involved.
import { NextRequest, NextResponse } from "next/server";
import { getTechStack } from "@/lib/metrics";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const category = req.nextUrl.searchParams.get("category")?.trim() || "cloudinary";
  const stacks = await getTechStack(category);
  return NextResponse.json({ ok: true, stacks });
}
