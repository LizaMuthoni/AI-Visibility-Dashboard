// GET /api/admin/access-requests - the website's access requests (J-05) for
// the Clients page, plus the categories an invite can use: ones with a study
// but no client login yet (J-07).
import { NextResponse } from "next/server";
import { requireAdmin, authErrorResponse } from "@/lib/auth/session";
import { listCategories } from "@/lib/metrics";
import { listClientAccounts } from "@/lib/auth/provisioning";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAdmin();
    const { listAccessRequests } = await import("@/lib/supabase");
    const [requests, categories, accounts] = await Promise.all([listAccessRequests(), listCategories(), listClientAccounts()]);
    const provisioned = new Set(accounts.map((a) => a.category));
    const invitable = categories
      .filter((c) => !provisioned.has(c.slug))
      .map((c) => ({ category: c.slug, brand: c.brand }));
    return NextResponse.json({ ok: true, requests, invitable });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return NextResponse.json(auth.body, { status: auth.status });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
