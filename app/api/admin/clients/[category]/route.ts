// PATCH /api/admin/clients/[category] - body can include `password` (resets
// it), `allowedAgents` (replaces the client's full access list of coding
// agent and AI model ids), and/or
// `status` (active/suspended/canceled), and/or `features` (ADM-05: the
// client's feature switches, e.g. { ai_models: true }). DELETE - removes the client's login
// entirely.
// POST - { action } on the login (ADM-03):
//   "resend_invite"   a new set-password link to the person it was invited for.
//   "cancel_invite"   removes a login nobody has signed in with, and puts its
//                     access request back in the inbox as approved.
//   "send_reset_link" a set-password link to the invited person, or to
//                     `email`; with no address, just returns the link.
// Each is refused unless lib/clientLogins.ts offers it for the login's state.
// If the email can't go out, the link comes back to pass on another way.
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, authErrorResponse } from "@/lib/auth/session";
import {
  clientIdToEmail,
  createSetPasswordToken,
  listClientAccounts,
  listLastSignIns,
  resetClientPassword,
  removeClientAccount,
  updateClientAgents,
  updateClientStatus,
} from "@/lib/auth/provisioning";
import { sendSetPasswordLink } from "@/lib/auth/setPasswordLinks";
import { invitesByCategory, loginActions, type LoginAction } from "@/lib/clientLogins";
import { setPasswordUrl } from "@/lib/accessRequests";
import { getEnv } from "@/lib/env";
import { logAdminChange } from "@/lib/adminAuditLog";
import { getClientFeatures, saveClientFeatures } from "@/lib/clientFeaturesServer";
import { parseFeatureUpdate } from "@/lib/clientFeatures";
import { ALL_TRACKED_AGENTS } from "@/lib/agents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_STATUSES = new Set(["active", "suspended", "canceled"]);

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ category: string }> }) {
  try {
    const session = await requireAdmin();
    const { category } = await params;
    const body = await req.json().catch(() => null);
    const before = (await listClientAccounts()).find((a) => a.category === category);
    const target = { targetType: "client_login", target: category, category };

    if (body?.password !== undefined) {
      const password = typeof body.password === "string" ? body.password : "";
      if (password.length < 8) {
        return NextResponse.json({ ok: false, error: "password must be at least 8 characters." }, { status: 400 });
      }
      await resetClientPassword(category, password);
      await logAdminChange(session, { ...target, action: "client_login.password_reset" });
    }

    if (body?.allowedAgents !== undefined) {
      if (!Array.isArray(body.allowedAgents) || !body.allowedAgents.every((a: unknown) => typeof a === "string")) {
        return NextResponse.json({ ok: false, error: "allowedAgents must be an array of agent ids." }, { status: 400 });
      }
      const validIds = new Set(ALL_TRACKED_AGENTS.map((a) => a.id));
      const allowedAgents = (body.allowedAgents as string[]).filter((id) => validIds.has(id));
      await updateClientAgents(category, allowedAgents);
      await logAdminChange(session, { ...target, action: "client_login.agents_changed", before: { allowedAgents: before?.allowedAgents ?? [] }, after: { allowedAgents } });
    }

    if (body?.status !== undefined) {
      if (typeof body.status !== "string" || !VALID_STATUSES.has(body.status)) {
        return NextResponse.json({ ok: false, error: "status must be active, suspended, or canceled." }, { status: 400 });
      }
      await updateClientStatus(category, body.status);
      await logAdminChange(session, { ...target, action: "client_login.status_changed", before: { status: before?.status ?? null }, after: { status: body.status } });
    }

    if (body?.features !== undefined) {
      const update = parseFeatureUpdate(body.features);
      if (!update) return NextResponse.json({ ok: false, error: "features must map ai_models, sandbox, approvals or experiments to true or false." }, { status: 400 });
      const was = await getClientFeatures(category);
      const next = { ...was, ...update };
      await saveClientFeatures(category, next);
      await logAdminChange(session, {
        ...target,
        action: "client_login.features_changed",
        before: Object.fromEntries(Object.keys(update).map((k) => [k, was[k as keyof typeof was]])),
        after: update,
      });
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
    const session = await requireAdmin();
    const { category } = await params;
    const before = (await listClientAccounts()).find((a) => a.category === category);
    await removeClientAccount(category);
    await logAdminChange(session, {
      action: "client_login.removed",
      targetType: "client_login",
      target: category,
      category,
      before: before ? { clientId: before.clientId, status: before.status, allowedAgents: before.allowedAgents } : null,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return NextResponse.json(auth.body, { status: auth.status });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

const ACTIONS: LoginAction[] = ["resend_invite", "cancel_invite", "send_reset_link"];

export async function POST(req: NextRequest, { params }: { params: Promise<{ category: string }> }) {
  try {
    const session = await requireAdmin();
    const { category } = await params;
    const body = await req.json().catch(() => null);
    const action = body?.action as LoginAction;
    if (!ACTIONS.includes(action)) {
      return NextResponse.json({ ok: false, error: `action must be one of ${ACTIONS.join(", ")}.` }, { status: 400 });
    }

    const { listAccessRequests, updateAccessRequest } = await import("@/lib/supabase");
    const [accounts, lastSignIns, requests] = await Promise.all([listClientAccounts(), listLastSignIns(), listAccessRequests()]);
    const account = accounts.find((a) => a.category === category);
    if (!account) return NextResponse.json({ ok: false, error: "This category has no login." }, { status: 404 });
    const request = invitesByCategory(requests).get(category) ?? null;
    const login = {
      provisioned: true,
      status: account.status,
      lastSignInAt: lastSignIns.get(account.authUserId) ?? null,
      invite: request ? { email: request.email, invitedAt: request.invited_at } : null,
    };
    if (!loginActions(login).includes(action)) {
      const why =
        action === "cancel_invite" && login.lastSignInAt
          ? "Someone has already signed in with this login. Suspend or cancel it instead."
          : account.status !== "active"
            ? "This login isn't active. Set it back to Active first."
            : "That isn't available for this login.";
      return NextResponse.json({ ok: false, error: why }, { status: 409 });
    }

    const appUrl = getEnv("APP_URL") || req.nextUrl.origin;

    if (action === "cancel_invite") {
      await removeClientAccount(category);
      if (request) await updateAccessRequest(request.id, { status: "approved", category: null, invited_at: null });
      await logAdminChange(session, { action: "client_login.invite_cancelled", targetType: "client_login", target: category, category, before: { invitedEmail: request?.email ?? null } });
      return NextResponse.json({ ok: true, cancelled: true });
    }

    if (action === "resend_invite" && request) {
      const result = await sendSetPasswordLink({ appUrl, category, to: request.email, fullName: request.full_name });
      if (result.emailed) await updateAccessRequest(request.id, { invited_at: new Date().toISOString() });
      await logAdminChange(session, { action: "client_login.invite_resent", targetType: "client_login", target: category, category, after: { to: request.email, emailed: result.emailed } });
      return NextResponse.json({ ok: true, to: request.email, ...result });
    }

    // send_reset_link
    const given = typeof body?.email === "string" ? body.email.trim() : "";
    if (given && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(given)) {
      return NextResponse.json({ ok: false, error: "That email address doesn't look right." }, { status: 400 });
    }
    const to = given || request?.email || "";
    if (!to) {
      const link = setPasswordUrl(appUrl, await createSetPasswordToken(clientIdToEmail(category)));
      await logAdminChange(session, { action: "client_login.reset_link_sent", targetType: "client_login", target: category, category, after: { to: null, emailed: false } });
      return NextResponse.json({ ok: true, emailed: false, error: "No email on record for this login, so here is the link to pass on.", link });
    }
    const result = await sendSetPasswordLink({ appUrl, category, to, fullName: request && to === request.email ? request.full_name : "", reset: true });
    await logAdminChange(session, { action: "client_login.reset_link_sent", targetType: "client_login", target: category, category, after: { to, emailed: result.emailed } });
    return NextResponse.json({ ok: true, to, ...result });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return NextResponse.json(auth.body, { status: auth.status });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
