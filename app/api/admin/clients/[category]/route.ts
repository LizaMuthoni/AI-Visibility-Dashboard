// PATCH /api/admin/clients/[category] - body can include `password` (resets
// it), `allowedAgents` (replaces the client's full access list of coding
// agent and AI model ids), and/or
// `status` (active/suspended/canceled). DELETE - removes the client's login
// entirely.
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, authErrorResponse } from "@/lib/auth/session";
import { resetClientPassword, removeClientAccount, updateClientAgents, updateClientStatus } from "@/lib/auth/provisioning";
import { ALL_TRACKED_AGENTS } from "@/lib/agents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_STATUSES = new Set(["active", "suspended", "canceled"]);

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ category: string }> }) {
  try {
    await requireAdmin();
    const { category } = await params;
    const body = await req.json().catch(() => null);

    if (body?.password !== undefined) {
      const password = typeof body.password === "string" ? body.password : "";
      if (password.length < 8) {
        return NextResponse.json({ ok: false, error: "password must be at least 8 characters." }, { status: 400 });
      }
      await resetClientPassword(category, password);
    }

    if (body?.allowedAgents !== undefined) {
      if (!Array.isArray(body.allowedAgents) || !body.allowedAgents.every((a: unknown) => typeof a === "string")) {
        return NextResponse.json({ ok: false, error: "allowedAgents must be an array of agent ids." }, { status: 400 });
      }
      const validIds = new Set(ALL_TRACKED_AGENTS.map((a) => a.id));
      const allowedAgents = (body.allowedAgents as string[]).filter((id) => validIds.has(id));
      await updateClientAgents(category, allowedAgents);
    }

    if (body?.status !== undefined) {
      if (typeof body.status !== "string" || !VALID_STATUSES.has(body.status)) {
        return NextResponse.json({ ok: false, error: "status must be active, suspended, or canceled." }, { status: 400 });
      }
      await updateClientStatus(category, body.status);
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return NextResponse.json(auth.body, { status: auth.status });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ category: string }> }) {
  try {
    await requireAdmin();
    const { category } = await params;
    await removeClientAccount(category);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return NextResponse.json(auth.body, { status: auth.status });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
