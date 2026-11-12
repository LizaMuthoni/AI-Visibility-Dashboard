// POST /api/fixes/request-help - Fix list's "Call in the cavalry" button.
// Lets a client ask the Agent Squared team to step in and handle something
// outside their own org (e.g. no engineer available to ship a fix).
// Emails the team inbox - see lib/email.ts.
import { NextRequest, NextResponse } from "next/server";
import { requireCategory, authErrorResponse, getSession } from "@/lib/auth/session";
import { getCategory } from "@/lib/queries";
import { requestAction } from "@/lib/actionService";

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

  const action = await requestAction({
    category,
    fixTitle: fixTitle || null,
    actionType: "help_email",
    payload: {
      subject: `${urgency === "high" ? "🚨" : "🆘"} Agent Squared: ${brand} needs a rescue (${urgencyLabel})`,
      html,
      requester_email: session?.email,
      urgency,
      message: message || contact,
    },
    actor: { id: session?.userId ?? null, role: session?.role ?? "system", category: session?.category ?? category, label: session?.email ?? "unknown" },
  });
  if (action.request.state !== "succeeded") {
    return NextResponse.json({ ok: false, error: action.request.execution_result?.error ?? "Help request failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, activationRequestId: action.request.execution_result?.activation_request_id, request: action.request });
}
