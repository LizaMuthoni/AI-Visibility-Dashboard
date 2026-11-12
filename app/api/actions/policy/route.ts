import { NextRequest, NextResponse } from "next/server";
import { authErrorResponse, requireCategory, requireSession } from "@/lib/auth/session";
import { auditInternalAction } from "@/lib/actionService";
import { getApprovalPolicy, saveApprovalPolicy } from "@/lib/actionService";
import type { ActionPolicy } from "@/lib/actionCore";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  let category: string;
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }
  try {
    const [policy, session] = await Promise.all([getApprovalPolicy(category), requireSession()]);
    return NextResponse.json({ ok: true, policy, viewer: { id: session.userId, role: session.role, category: session.category } });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const body = await req.json().catch(() => null);
  let category: string;
  try {
    category = await requireCategory(typeof body?.category === "string" ? body.category : null);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }
  try {
    const session = await requireSession();
    const current = await getApprovalPolicy(category);
    let next: ActionPolicy;
    if (session.role === "client") {
      const delegated = Array.isArray(body?.delegated_roles) ? body.delegated_roles : [];
      if (delegated.some((role: unknown) => role !== "team" && role !== "admin")) {
        return NextResponse.json({ ok: false, error: "delegated_roles may contain only team or admin" }, { status: 400 });
      }
      next = { ...current, delegated_roles: [...new Set(delegated)] as Array<"team" | "admin"> };
    } else if (session.role === "admin") {
      const allowedTypes = ["google_sheets_export", "airtable_export", "slack_message"];
      const required = Array.isArray(body?.require_approval) ? body.require_approval : [];
      const approvers = Array.isArray(body?.approver_roles) ? body.approver_roles : [];
      if (required.some((type: unknown) => !allowedTypes.includes(String(type))) || approvers.some((role: unknown) => role !== "client" && role !== "team" && role !== "admin")) {
        return NextResponse.json({ ok: false, error: "Policy contains an unsupported action or approver role" }, { status: 400 });
      }
      next = {
        ...current,
        require_approval: [...new Set(required)] as string[],
        approver_roles: [...new Set(approvers)] as ActionPolicy["approver_roles"],
        allow_self_approval: body?.allow_self_approval === true,
      };
    } else {
      return NextResponse.json({ ok: false, error: "Only admins can edit policy; clients may opt in to delegated approvers." }, { status: 403 });
    }
    await saveApprovalPolicy(category, next, session.userId);
    await auditInternalAction({
      category,
      actionType: "approval_policy",
      eventType: "policy_updated",
      actor: { id: session.userId, role: session.role, category: session.category, label: session.email },
      details: { policy: next },
    });
    return NextResponse.json({ ok: true, policy: next });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
