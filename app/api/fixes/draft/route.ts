// POST /api/fixes/draft - has an LLM draft the actual replacement content
// for a fix (copy, comparison table, etc.) so "get the agent working on it"
// produces something concrete to paste, not just a vague dispatch.
import { NextRequest, NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { getOpenRouterClient, DEFAULT_OPENROUTER_MODEL } from "@/lib/openrouter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!getEnv("OPENROUTER_API_KEY")) {
    return NextResponse.json({ ok: false, error: "OPENROUTER_API_KEY is not configured on the server." }, { status: 500 });
  }

  const body = await req.json().catch(() => null);
  const brand = typeof body?.brand === "string" ? body.brand : "the brand";
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const action = typeof body?.action === "string" ? body.action.trim() : "";
  const why = typeof body?.why === "string" ? body.why.trim() : "";
  const sources = Array.isArray(body?.sources) ? body.sources : [];

  if (!title || !action) {
    return NextResponse.json({ ok: false, error: "title and action are required" }, { status: 400 });
  }

  const sourceList = sources
    .slice(0, 4)
    .map((s: { url: string; note?: string }) => `- ${s.url}${s.note ? ` — ${s.note}` : ""}`)
    .join("\n");

  const prompt = `You are a content/growth engineer drafting the actual replacement copy for a fix on ${brand}'s website.

Fix: ${title}
What to do: ${action}
${why ? `Why it matters: ${why}` : ""}
${sourceList ? `Sources to reference:\n${sourceList}` : ""}

Write the ready-to-paste content: a short headline, 2-4 sentences of body copy implementing the change, and (if relevant) a brief comparison table in markdown naming the specific competitors mentioned above. Be concrete and specific to this fix, not generic advice.`;

  try {
    const client = getOpenRouterClient();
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
