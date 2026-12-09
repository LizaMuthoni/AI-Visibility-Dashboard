import { NextRequest, NextResponse } from "next/server";
import { authErrorResponse, requireCategory, requireSession } from "@/lib/auth/session";
import { auditInternalAction } from "@/lib/actionService";
import { getApprovalPolicy, saveApprovalPolicy } from "@/lib/actionService";
import { notifyClientsOfAdminDelegation } from "@/lib/actionNotifications";
import type { ActionPolicy } from "@/lib/actionCore";

export const dynamic = "force-dynamic";

const ACTION_TYPES = ["google_sheets_export", "airtable_export", "slack_message"];
const APPROVER_ROLES = ["client", "team", "admin"];
const DELEGATE_ROLES = ["team", "admin"];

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

const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

export async function PUT(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const requestedCategory = typeof body?.category === "string" ? body.category.trim() : null;
  let category: string;
  try {
    category = await requireCategory(requestedCategory);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }
  try {
    const session = await requireSession();
    // A client naming another category is refused rather than silently
    // redirected to their own category's policy.
    if (session.role === "client" && requestedCategory && requestedCategory !== category) {
      return bad("You can only change the approval policy for your own category.", 403);
    }
    const current = await getApprovalPolicy(category);
    let next: ActionPolicy;
    let adminDelegation: NonNullable<ActionPolicy["delegation"]> | null = null;

    if (session.role === "client") {
      const delegated = Array.isArray(body?.delegated_roles) ? body.delegated_roles : [];
      if (delegated.some((role: unknown) => !DELEGATE_ROLES.includes(String(role)))) {
        return bad("delegated_roles may contain only team or admin");
      }
      // A client-made choice replaces any earlier admin-enabled delegation record.
      next = { ...current, delegated_roles: [...new Set(delegated)] as Array<"team" | "admin">, delegation: null };
    } else if (session.role === "admin") {
      // Partial updates keep every field the body does not mention.
      const required = body?.require_approval === undefined ? current.require_approval : body.require_approval;
      const approvers = body?.approver_roles === undefined ? current.approver_roles : body.approver_roles;
      const selfApproval = body?.allow_self_approval === undefined ? current.allow_self_approval : body.allow_self_approval;
      if (!Array.isArray(required) || required.some((type: unknown) => !ACTION_TYPES.includes(String(type)))) {
        return bad("require_approval must be a list of supported action types");
      }
      if (!Array.isArray(approvers) || approvers.some((role: unknown) => !APPROVER_ROLES.includes(String(role)))) {
        return bad("approver_roles may contain only client, team or admin");
      }
      if (typeof selfApproval !== "boolean") return bad("allow_self_approval must be true or false");

      let delegated = current.delegated_roles;
      let delegation = current.delegation ?? null;
      if (body?.delegated_roles !== undefined) {
        if (!Array.isArray(body.delegated_roles) || body.delegated_roles.some((role: unknown) => !DELEGATE_ROLES.includes(String(role)))) {
          return bad("delegated_roles may contain only team or admin");
        }
        const requested = [...new Set(body.delegated_roles)] as Array<"team" | "admin">;
        const added = requested.filter((role) => !current.delegated_roles.includes(role));
        if (added.length > 0) {
          const reference = typeof body?.reference === "string" ? body.reference.trim() : "";
          if (!reference) return bad("A reference (ticket, email or agreement) is required when an admin enables delegated approval.");
          if (reference.length > 500) return bad("reference must be 500 characters or fewer");
          delegation = { enabled_by: session.userId, enabled_by_role: "admin", roles: requested, reference, enabled_at: new Date().toISOString() };
          adminDelegation = delegation;
        } else if (requested.length === 0) {
          delegation = null;
        }
        delegated = requested;
      }

      next = {
        ...current,
        require_approval: [...new Set(required)] as string[],
        approver_roles: [...new Set(approvers)] as ActionPolicy["approver_roles"],
        allow_self_approval: selfApproval,
        delegated_roles: delegated,
        delegation,
      };
    } else {
      return bad("Only admins can edit policy; clients may opt in to delegated approvers.", 403);
    }

    await saveApprovalPolicy(category, next, session.userId);
    if (session.role !== "client") {
      const { logAdminChange } = await import("@/lib/adminAuditLog");
      const pick = (p: ActionPolicy) => ({ require_approval: p.require_approval, approver_roles: p.approver_roles, allow_self_approval: p.allow_self_approval, delegated_roles: p.delegated_roles });
      await logAdminChange(session, { action: "approval_policy.changed", targetType: "approval_policy", target: category, category, before: pick(current), after: pick(next), note: adminDelegation?.reference ?? null });
    }
    const actor = { id: session.userId, role: session.role, category: session.category, label: session.email };
    await auditInternalAction({ category, actionType: "approval_policy", eventType: "policy_updated", actor, details: { policy: next } });
    if (adminDelegation) {
      const notified = await notifyClientsOfAdminDelegation(category, adminDelegation, session.email);
      await auditInternalAction({
        category,
        actionType: "approval_policy",
        eventType: "delegation_enabled_by_admin",
        actor,
        details: { roles: adminDelegation.roles, reference: adminDelegation.reference, clients_notified: notified.sent, notification_error: notified.error ?? null },
      });
    }
    return NextResponse.json({ ok: true, policy: next });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
