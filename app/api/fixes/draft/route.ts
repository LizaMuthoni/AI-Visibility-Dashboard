// POST /api/fixes/draft - has an LLM draft the actual replacement content
// for a fix (copy, comparison table, etc.) so "get the agent working on it"
// produces something concrete to paste, not just a vague dispatch.
import { NextRequest, NextResponse } from "next/server";
import { getOpenRouterClientForCategory, DEFAULT_OPENROUTER_MODEL } from "@/lib/openrouter";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";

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

  const brand = typeof body?.brand === "string" ? body.brand : "the brand";
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const action = typeof body?.action === "string" ? body.action.trim() : "";
  const why = typeof body?.why === "string" ? body.why.trim() : "";
  const sources = Array.isArray(body?.sources) ? body.sources : [];
  const previousDraft = typeof body?.previousDraft === "string" ? body.previousDraft.trim() : "";
  const feedback = typeof body?.feedback === "string" ? body.feedback.trim() : "";

  if (!title || !action) {
    return NextResponse.json({ ok: false, error: "title and action are required" }, { status: 400 });
  }

  const sourceList = sources
    .slice(0, 4)
    .map((s: { url: string; note?: string }) => `- ${s.url}${s.note ? ` — ${s.note}` : ""}`)
    .join("\n");

  // A "revise" pass (part of the draft -> review -> revise loop) edits the
  // previous draft per the given feedback instead of starting from scratch,
  // so earlier good parts aren't lost on a small requested change.
  const prompt = previousDraft
    ? `You are a content/growth engineer revising draft copy for a fix on ${brand}'s website.

Fix: ${title}
What to do: ${action}
${why ? `Why it matters: ${why}` : ""}

Previous draft:
${previousDraft}

Requested changes: ${feedback || "Tighten it up and make it more concrete."}

Write the full revised, ready-to-paste content incorporating the requested changes - not just a diff or description of what changed.`
    : `You are a content/growth engineer drafting the actual replacement copy for a fix on ${brand}'s website.

Fix: ${title}
What to do: ${action}
${why ? `Why it matters: ${why}` : ""}
${sourceList ? `Sources to reference:\n${sourceList}` : ""}

Write the ready-to-paste content: a short headline, 2-4 sentences of body copy implementing the change, and (if relevant) a brief comparison table in markdown naming the specific competitors mentioned above. Be concrete and specific to this fix, not generic advice.`;

  try {
    const client = await getOpenRouterClientForCategory(category);
    const response = await client.chat.completions.create({
      model: DEFAULT_OPENROUTER_MODEL,
      messages: [{ role: "user", content: prompt }],
      max_tokens: 700,
    });
    const draft = response.choices[0]?.message?.content ?? "";
    return NextResponse.json({ ok: true, draft });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
