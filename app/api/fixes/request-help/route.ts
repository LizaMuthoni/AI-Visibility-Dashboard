// POST /api/fixes/request-help - Fix list's "Call in the cavalry" button.
// Lets a client ask the Agent Squared team to step in and handle something
// outside their own org (e.g. no engineer available to ship a fix).
// Emails the team inbox - see lib/email.ts.
import { NextRequest, NextResponse } from "next/server";
import { requireCategory, authErrorResponse, getSession } from "@/lib/auth/session";
import { getCategory, getFixes } from "@/lib/queries";
import { requestAction } from "@/lib/actionService";
import { describeEvidence, describePriorAttempts } from "@/lib/fixHandoff";
import { makeFixReference } from "@/lib/fixReference";
import { findRecentHelpRequest } from "@/lib/actionDuplicates";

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

  // What the team needs to start without asking the customer to repeat
  // themselves: the observed evidence and what has already been tried.
  let evidence = "";
  let priorAttempts = "";
  let fixId = "";
  if (fixTitle) {
    try {
      const fix = (await getFixes(category, { withEvidence: true })).find((f) => f.title === fixTitle);
      if (fix) {
        fixId = fix.fix_id;
        evidence = describeEvidence(fix).join("\n").slice(0, 3000);
      }
    } catch {
      // Evidence is additive.
    }
    priorAttempts = (await describePriorAttempts(category, fixTitle).catch(() => [])).join("\n").slice(0, 3000);
  }
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br/>");

  const html = `
    <p><strong>${brand}</strong> (category: ${category}) needs help from the team - they don't have the resources in-house to ship this.</p>
    <p>Urgency: ${urgencyLabel}</p>
    ${fixTitle ? `<p>Fix: ${fixTitle}<br/>Fix ID: ${fixId || makeFixReference(category, fixTitle)}</p>` : ""}
    ${session?.email ? `<p>Requested by: ${session.email}</p>` : ""}
    ${contact ? `<p>Best way to reach them: ${contact}</p>` : ""}
    ${message ? `<p>Message:</p><p>${message.replace(/\n/g, "<br/>")}</p>` : ""}
    ${evidence ? `<p><strong>Observed evidence</strong></p><p>${esc(evidence)}</p>` : ""}
    ${priorAttempts ? `<p><strong>Already tried</strong></p><p>${esc(priorAttempts)}</p>` : ""}
  `;

  if (fixTitle) {
    const duplicate = await findRecentHelpRequest({
      category,
      fixTitle,
      message: message || contact,
      urgency,
      requesterEmail: session?.email,
    }).catch(() => null);
    if (duplicate) {
      return NextResponse.json({ ok: true, duplicate: true, activationRequestId: duplicate.activationRequestId, actionId: duplicate.actionId });
    }
  }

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
      evidence,
      prior_attempts: priorAttempts,
    },
    actor: { id: session?.userId ?? null, role: session?.role ?? "system", category: session?.category ?? category, label: session?.email ?? "unknown" },
  });
  if (action.request.state !== "succeeded") {
    return NextResponse.json({ ok: false, error: action.request.execution_result?.error ?? "Help request failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, activationRequestId: action.request.execution_result?.activation_request_id, request: action.request });
}
