import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, authErrorResponse } from "@/lib/auth/session";
import { approvalFor, salesQuote } from "@/lib/salesResults";
import { salesResults } from "@/lib/salesResultsServer";
import { supabase } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (data: object, status = 200) => NextResponse.json(data, { status, headers: {"Cache-Control":"private, no-store"} });
function failure(err: unknown) {
  const auth = authErrorResponse(err);
  return auth ? reply(auth.body, auth.status) : reply({error:"Could not verify sales results. No export is available."}, 503);
}

export async function GET() {
  try {
    await requireAdmin();
    return reply({results: await salesResults()});
  } catch (err) { return failure(err); }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAdmin();
    if (!request.headers.get("content-type")?.startsWith("application/json")) return reply({error:"JSON required."},415);
    const data = await request.json().catch(()=>null);
    if (!Number.isSafeInteger(data?.id) || data.id < 1) return reply({error:"Select a retest."},400);
    // Re-read both the measurements and the latest consent on every export.
    const [row] = await salesResults(data.id);
    if (!row || row.revision !== data.revision) return reply({error:"This result changed. Reload and review it."},409);
    if (data.action === "export") {
      const quote = salesQuote(row);
      return quote ? reply({quote}) : reply({error:"This result is not approved for sharing."},403);
    }
    if (data.action !== "approve" && data.action !== "revoke") return reply({error:"Unknown action."},400);
    const approval = data.action === "approve" ? approvalFor(data, row.to) : null;
    if (data.action === "approve" && (row.blocked || !approval || data.confirmed !== true))
      return reply({error:"Confirm documented client approval and enter a valid name and date."},400);
    const {error} = await supabase.from("admin_audit_events").insert({
      actor_id:actor.userId, actor_email:actor.email, category:row.category, target_type:"sales_retest",
      target:String(row.id), action:approval ? "sales.approved" : "sales.revoked",
      before:row.approval, after:{...approval, revision:row.revision},
    });
    if (error) return reply({error:"The approval record could not be saved."},503);
    return reply({results:await salesResults()});
  } catch (err) { return failure(err); }
}
