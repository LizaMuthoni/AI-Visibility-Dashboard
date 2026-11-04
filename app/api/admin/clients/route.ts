// GET /api/admin/clients - lists every category with its provisioning
// status. POST /api/admin/clients - creates a new client login for a
// category (body: { category, password }).
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, authErrorResponse } from "@/lib/auth/session";
import { listCategories } from "@/lib/metrics";
import { createClientAccount, listClientAccounts } from "@/lib/auth/provisioning";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAdmin();
    const [categories, accounts] = await Promise.all([listCategories(), listClientAccounts()]);
    const byCategory = new Map(accounts.map((a) => [a.category, a]));
    let ownLlmCategories: Set<string>;
    try {
      const { listOwnLlmConnectedCategories } = await import("@/lib/supabase");
      ownLlmCategories = await listOwnLlmConnectedCategories();
    } catch {
      ownLlmCategories = new Set();
    }
    const clients = categories.map((c) => {
      const account = byCategory.get(c.slug);
      return {
        category: c.slug,
        brand: c.brand,
        provisioned: !!account,
        clientId: account?.clientId ?? null,
        allowedAgents: account?.allowedAgents ?? [],
        status: account?.status ?? "active",
        createdAt: account?.createdAt ?? null,
        ownLlmConnected: ownLlmCategories.has(c.slug),
        isDemo: c.is_demo,
      };
    });
    return NextResponse.json({ ok: true, clients });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return NextResponse.json(auth.body, { status: auth.status });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireAdmin();
    const body = await req.json().catch(() => null);
    const category = typeof body?.category === "string" ? body.category.trim() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    if (!category || password.length < 8) {
      return NextResponse.json(
        { ok: false, error: "category is required and password must be at least 8 characters." },
        { status: 400 }
      );
    }
    const account = await createClientAccount(category, password);
    return NextResponse.json({ ok: true, account });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return NextResponse.json(auth.body, { status: auth.status });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
