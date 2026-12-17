// POST /api/admin/access-requests/[id] - what the team does with one access
// request (J-07). Body:
//   { action: "accept", newClient: true } - for a brand-new client: creates an
//     empty category from the request's company and website, marks the request
//     accepted and emails "we're working on your request". No login yet.
//   { action: "accept", category } - the same for an existing category that
//     has no login.
//   { action: "invite" } - the later step, for an accepted request: creates
//     the category's client login (if it has none) with a random password and
//     emails the requester a one-time link to set their own.
//   { action: "resend" } - a new set-password link for an invited request.
//   { action: "decline" }
//   { action: "note", note } - the team's own note, at any status (ADM-04).
// If the set-password email can't be sent, the link is returned so the admin
// can pass it on another way.
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, authErrorResponse } from "@/lib/auth/session";
import { listCategories } from "@/lib/metrics";
import { createInvitedClientAccount, listClientAccounts } from "@/lib/auth/provisioning";
import { sendSetPasswordLink } from "@/lib/auth/setPasswordLinks";
import { logAdminChange } from "@/lib/adminAuditLog";
import { acceptedEmail, allowedActions, cleanTeamNote, domainFromWebsite, newClientSlug, wantsSampleReport, type AccessRequestRow } from "@/lib/accessRequests";
import { getEnv } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function appUrl(req: NextRequest): string {
  return (getEnv("APP_URL") || req.nextUrl.origin).replace(/\/+$/, "");
}

async function sendInvite(req: NextRequest, request: AccessRequestRow, category: string) {
  return sendSetPasswordLink({ appUrl: appUrl(req), category, to: request.email, fullName: request.full_name });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireAdmin();
    const id = Number.parseInt((await params).id, 10);
    const body = await req.json().catch(() => null);
    const action = typeof body?.action === "string" ? body.action : "";
    const { getAccessRequest, updateAccessRequest } = await import("@/lib/supabase");

    const request = Number.isInteger(id) ? await getAccessRequest(id) : null;
    if (!request) return NextResponse.json({ ok: false, error: "No such access request." }, { status: 404 });
    if (action === "note") {
      const note = cleanTeamNote(body?.note);
      await updateAccessRequest(id, { team_note: note });
      await logAdminChange(session, { action: "access_request.noted", targetType: "access_request", target: request.email, category: request.category, before: { team_note: request.team_note ?? null }, after: { team_note: note } });
      return NextResponse.json({ ok: true, team_note: note });
    }
    if (!(allowedActions(request.status, request.category) as string[]).includes(action)) {
      return NextResponse.json({ ok: false, error: `Can't ${action || "do that"} for a request that is ${request.status}.` }, { status: 409 });
    }

    if (action === "decline") {
      await updateAccessRequest(id, { status: "declined" });
      await logAdminChange(session, { action: "access_request.declined", targetType: "access_request", target: request.email, category: request.category, before: { status: request.status }, after: { status: "declined" } });
      return NextResponse.json({ ok: true, status: "declined" });
    }

    if (action === "resend") {
      if (!request.category) return NextResponse.json({ ok: false, error: "This request has no category to resend for." }, { status: 409 });
      const result = await sendInvite(req, request, request.category);
      if (result.emailed) await updateAccessRequest(id, { invited_at: new Date().toISOString() });
      await logAdminChange(session, { action: "access_request.resent", targetType: "access_request", target: request.email, category: request.category, after: { emailed: result.emailed } });
      return NextResponse.json({ ok: true, status: "invited", ...result });
    }

    const [categories, accounts] = await Promise.all([listCategories(), listClientAccounts()]);

    if (action === "accept") {
      const newClient = body?.newClient === true;
      let category = typeof body?.category === "string" ? body.category.trim() : "";
      if (newClient) {
        category = newClientSlug(request.company, [...categories.map((c) => c.slug), ...accounts.map((a) => a.category)]);
        if (!category) {
          return NextResponse.json({ ok: false, error: "The company name has no letters or numbers to make a login name from. Pick an existing category instead." }, { status: 400 });
        }
        const { supabase } = await import("@/lib/supabase");
        const { error: catError } = await supabase.from("categories").insert({
          slug: category,
          brand: request.company.trim().slice(0, 120),
          brand_domain: domainFromWebsite(request.website),
          config_json: "{}",
          is_demo: false,
        });
        if (catError) return NextResponse.json({ ok: false, error: `Couldn't create the client's category: ${catError.message}` }, { status: 500 });
      } else {
        if (!categories.some((c) => c.slug === category)) {
          return NextResponse.json({ ok: false, error: "Pick a category that has a study set up." }, { status: 400 });
        }
        if (accounts.some((a) => a.category === category)) {
          return NextResponse.json(
            { ok: false, error: "That category already has a login. Share it, or reset its password from the table below." },
            { status: 409 }
          );
        }
      }
      await updateAccessRequest(id, { status: "approved", category });
      const email = acceptedEmail({ fullName: request.full_name, company: request.company, sampleReport: wantsSampleReport(request.note) });
      const { sendEmail, TEAM_ESCALATION_EMAILS } = await import("@/lib/email");
      const sent = await sendEmail({ to: [request.email], subject: email.subject, html: email.html, replyTo: TEAM_ESCALATION_EMAILS[0] });
      await logAdminChange(session, { action: "access_request.accepted", targetType: "access_request", target: request.email, category, before: { status: request.status }, after: { status: "approved", category, emailed: sent.ok, newClient } });
      return NextResponse.json({ ok: true, status: "approved", category, emailed: sent.ok, ...(sent.ok ? {} : { error: sent.error }) });
    }

    // invite: send access to an accepted request
    const category = request.category;
    if (!category) return NextResponse.json({ ok: false, error: "Accept the request first." }, { status: 409 });
    if (!accounts.some((a) => a.category === category)) await createInvitedClientAccount(category);
    const result = await sendInvite(req, request, category);
    await updateAccessRequest(id, { status: "invited", category, invited_at: result.emailed ? new Date().toISOString() : null });
    await logAdminChange(session, { action: "access_request.invited", targetType: "access_request", target: request.email, category, before: { status: request.status }, after: { status: "invited", category, emailed: result.emailed } });
    return NextResponse.json({ ok: true, status: "invited", category, ...result });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return NextResponse.json(auth.body, { status: auth.status });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
