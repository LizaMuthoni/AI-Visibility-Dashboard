// GET /api/admin/clients - lists every category with its provisioning
// status, and for each login its state, last sign-in, the invite it came
// from and what an admin can do with it (ADM-03). POST /api/admin/clients - creates a new client login for a
// category (body: { category, password }).
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, authErrorResponse } from "@/lib/auth/session";
import { listCategories } from "@/lib/metrics";
import { createClientAccount, listClientAccounts, listLastSignIns } from "@/lib/auth/provisioning";
import { invitesByCategory, loginActions, loginState } from "@/lib/clientLogins";
import { listClientFeatures } from "@/lib/clientFeaturesServer";
import { resolveFeatures } from "@/lib/clientFeatures";
import { AI_MODELS_VISIBLE } from "@/lib/agentGroup";
import { logAdminChange } from "@/lib/adminAuditLog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAdmin();
    const { listAccessRequests } = await import("@/lib/supabase");
    const [categories, accounts, lastSignIns, requests] = await Promise.all([
      listCategories(),
      listClientAccounts(),
      listLastSignIns().catch(() => new Map<string, string | null>()),
      listAccessRequests().catch(() => []),
    ]);
    const features = await listClientFeatures().catch(() => new Map());
    const byCategory = new Map(accounts.map((a) => [a.category, a]));
    const invites = invitesByCategory(requests);
    let ownLlmCategories: Set<string>;
    try {
      const { listOwnLlmConnectedCategories } = await import("@/lib/supabase");
      ownLlmCategories = await listOwnLlmConnectedCategories();
    } catch {
      ownLlmCategories = new Set();
    }
    const clients = categories.map((c) => {
      const account = byCategory.get(c.slug);
      const request = invites.get(c.slug);
      const login = {
        provisioned: !!account,
        status: account?.status ?? ("active" as const),
        lastSignInAt: account ? (lastSignIns.get(account.authUserId) ?? null) : null,
        invite: request ? { email: request.email, invitedAt: request.invited_at } : null,
      };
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
        lastSignInAt: login.lastSignInAt,
        invite: request ? { requestId: request.id, email: request.email, fullName: request.full_name, invitedAt: request.invited_at } : null,
        features: features.get(c.slug) ?? resolveFeatures(null, AI_MODELS_VISIBLE),
        loginState: loginState(login),
        loginActions: loginActions(login),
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
    const session = await requireAdmin();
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
    await logAdminChange(session, { action: "client_login.created", targetType: "client_login", target: category, category, after: { clientId: account.clientId, how: "typed password" } });
    return NextResponse.json({ ok: true, account });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return NextResponse.json(auth.body, { status: auth.status });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
