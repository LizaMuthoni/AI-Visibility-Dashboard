import { NextRequest, NextResponse } from "next/server";
import { authErrorResponse, requireCategory } from "@/lib/auth/session";
import { supabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  let category: string;
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }
  let query = supabase.from("action_audit_events").select("id, action_id, category, fix_ref, action_type, event_type, actor_id, actor_role, actor_label, details, occurred_at")
    .eq("category", category).order("occurred_at", { ascending: false }).limit(200);
  const actionId = req.nextUrl.searchParams.get("actionId");
  if (actionId) query = query.eq("action_id", actionId);
  try {
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return NextResponse.json({ ok: true, events: data ?? [] });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
