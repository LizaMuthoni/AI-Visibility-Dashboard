// POST /api/agents/request - "Request more agents" on the Agents page lets
// a client ask the team to grant access to additional tracked agents.
// Emails the team inbox (see lib/email.ts) instead of writing anywhere in
// Supabase - this is a one-off human request, not a durable record this
// app needs to query later.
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

  const message = typeof body?.message === "string" ? body.message.trim().slice(0, 2000) : "";
  const [categoryRow, session] = await Promise.all([getCategory(category), getSession()]);
  const brand = categoryRow?.brand ?? category;

  const html = `
    <p><strong>${brand}</strong> (category: ${category}) requested access to more tracked agents.</p>
    ${session?.email ? `<p>Requested by: ${session.email}</p>` : ""}
    ${message ? `<p>Message:</p><p>${message.replace(/\n/g, "<br/>")}</p>` : ""}
  `;

  const action = await requestAction({
    category,
    actionType: "help_email",
    payload: { subject: `Agent Squared: ${brand} wants more agents`, html },
    actor: { id: session?.userId ?? null, role: session?.role ?? "system", category: session?.category ?? category, label: session?.email ?? "unknown" },
  });
  if (action.request.state !== "succeeded") return NextResponse.json({ ok: false, error: action.request.execution_result?.error ?? "Request email failed" }, { status: 500 });
  return NextResponse.json({ ok: true, request: action.request });
}
