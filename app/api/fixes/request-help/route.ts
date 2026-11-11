// POST /api/fixes/request-help - Fix list's "Call in the cavalry" button.
// Lets a client ask the Agent Squared team to step in and handle something
// outside their own org (e.g. no engineer available to ship a fix).
// Emails the team inbox - see lib/email.ts.
import { NextRequest, NextResponse } from "next/server";
import { requireCategory, authErrorResponse, getSession } from "@/lib/auth/session";
import { getCategory } from "@/lib/queries";
import { sendEmail, TEAM_ESCALATION_EMAILS } from "@/lib/email";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);

  let category: string;
  try {
    category = await requireCategory(typeof body?.category === "string" ? body.category : null);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  const fixTitle = typeof body?.fixTitle === "string" ? body.fixTitle.trim().slice(0, 300) : "";
  const message = typeof body?.message === "string" ? body.message.trim().slice(0, 2000) : "";
  const urgency = ["low", "medium", "high"].includes(body?.urgency) ? body.urgency : "medium";
  const contact = typeof body?.contact === "string" ? body.contact.trim().slice(0, 200) : "";
  const [categoryRow, session] = await Promise.all([getCategory(category), getSession()]);
  const brand = categoryRow?.brand ?? category;
  const urgencyLabel = { low: "Whenever", medium: "This week", high: "On fire 🔥" }[urgency as "low" | "medium" | "high"];

  const html = `
    <p><strong>${brand}</strong> (category: ${category}) needs help from the team - they don't have the resources in-house to ship this.</p>
    <p>Urgency: ${urgencyLabel}</p>
    ${fixTitle ? `<p>Fix: ${fixTitle}</p>` : ""}
    ${session?.email ? `<p>Requested by: ${session.email}</p>` : ""}
    ${contact ? `<p>Best way to reach them: ${contact}</p>` : ""}
    ${message ? `<p>Message:</p><p>${message.replace(/\n/g, "<br/>")}</p>` : ""}
  `;

  const result = await sendEmail({
    to: TEAM_ESCALATION_EMAILS,
    subject: `${urgency === "high" ? "🚨" : "🆘"} Agent Squared: ${brand} needs a rescue (${urgencyLabel})`,
    html,
  });

  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 500 });
  }

  // A real tracked ticket (owner, status, deliverable), not just an email -
  // lets the fix show who's working the activation request and its
  // progress, instead of the request only living in an inbox. Email still
  // goes out above so the team gets paged immediately either way.
  let activationRequestId: number | null = null;
  if (fixTitle) {
    try {
      const { createActivationRequest } = await import("@/lib/supabase");
      activationRequestId = await createActivationRequest({
        category,
        fixTitle,
        requesterEmail: session?.email,
        urgency: urgency as "low" | "medium" | "high",
        message: message || contact || undefined,
      });
    } catch {
      // Ticket table may not be migrated yet - the email already went out,
      // so don't fail the whole request over this.
    }
  }

  return NextResponse.json({ ok: true, activationRequestId });
}
