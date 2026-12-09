// GET /api/fixes/history?category=&fixTitle= - one fix's history (IMP-10):
// status changes, drafts, routes, help requests, retests and approval-flow
// events, newest first, each with who and when. Clients get the client view
// from lib/fixHistory.ts (no internal detail, the team as "AgentSq team");
// admin, team and viewer logins get the full view.
import { NextRequest, NextResponse } from "next/server";
import { requireCategory, authErrorResponse, getSession } from "@/lib/auth/session";
import { getFixStatusHistory, listActivationRequests, listFixDrafts, listFixRetests, listRouteAttempts, supabase } from "@/lib/supabase";
import { listTeamMembers } from "@/lib/auth/team";
import { makeFixReference } from "@/lib/fixReference";
import { buildFixHistory, type AuditRow } from "@/lib/fixHistory";

export const dynamic = "force-dynamic";

/** A source whose table isn't migrated yet just adds nothing. */
async function orEmpty<T>(load: Promise<T[]>): Promise<T[]> {
  try {
    return await load;
  } catch {
    return [];
  }
}

export async function GET(req: NextRequest) {
  const fixTitle = req.nextUrl.searchParams.get("fixTitle")?.trim() ?? "";
  if (!fixTitle) {
    return NextResponse.json({ ok: false, error: "fixTitle is required" }, { status: 400 });
  }

  let category: string;
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  try {
    const session = await getSession();
    const audience = session && session.role !== "client" ? "staff" : "client";
    const fixRef = makeFixReference(category, fixTitle);
    const [statusChanges, drafts, routeAttempts, helpRequests, retests, audit, team] = await Promise.all([
      orEmpty(getFixStatusHistory(category, fixTitle, 200)),
      orEmpty(listFixDrafts(category, fixTitle, 100)),
      orEmpty(listRouteAttempts(category, fixTitle)),
      orEmpty(listActivationRequests(category, fixTitle)),
      orEmpty(listFixRetests(category, fixTitle)),
      orEmpty(
        Promise.resolve(
          supabase
            .from("action_audit_events")
            .select("action_type, event_type, actor_role, actor_label, details, occurred_at")
            .eq("category", category)
            .eq("fix_ref", fixRef ?? "")
            .order("occurred_at", { ascending: false })
            .limit(200)
        ).then(({ data, error }) => {
          if (error) throw new Error(error.message);
          return (data ?? []) as AuditRow[];
        })
      ),
      orEmpty(listTeamMembers()),
    ]);
    const history = buildFixHistory(
      { statusChanges, drafts, routeAttempts, helpRequests, retests, audit },
      { audience, teamEmails: new Set(team.map((m) => m.email.toLowerCase())) }
    );
    return NextResponse.json({ ok: true, audience, history });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
