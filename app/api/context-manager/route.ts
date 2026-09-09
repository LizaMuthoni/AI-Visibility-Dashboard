// POST /api/context-manager — RAG chatbox backend. Retrieves the current
// category's sessions/entities relevant to the user's question by simple
// keyword matching, then asks an LLM to answer grounded in that context.
import { NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";
import { getCategory, getEntities, getSessionsForContext } from "@/lib/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "but", "is", "are", "was", "were", "what", "which",
  "who", "how", "why", "when", "where", "should", "would", "could", "can", "do", "does",
  "for", "to", "of", "in", "on", "with", "about", "vs", "versus", "compare", "my", "our",
  "i", "we", "you", "it", "this", "that", "best", "use", "using",
]);

function keywordsOf(text: string): string[] {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length > 2 && !STOPWORDS.has(w))
    )
  );
}

/** Naive keyword-overlap retrieval — scores each session by how many of the
 *  question's keywords appear in its prompt/answer/vendor names, no vector
 *  index required given the small per-category session counts. */
function retrieveRelevantSessions(category: string, question: string, limit = 8) {
  const keywords = keywordsOf(question);
  const sessions = getSessionsForContext(category);
  if (keywords.length === 0) return sessions.slice(0, limit);

  const scored = sessions.map((s) => {
    const haystack = keywordsOf(
      `${s.prompt} ${s.answer_summary ?? ""} ${s.vendors.map((v) => v.name).join(" ")}`
    );
    const haystackSet = new Set(haystack);
    const score = keywords.reduce((n, kw) => n + (haystackSet.has(kw) ? 1 : 0), 0);
    return { session: s, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const withMatches = scored.filter((s) => s.score > 0);
  return (withMatches.length > 0 ? withMatches : scored).slice(0, limit).map((s) => s.session);
}

export async function POST(req: NextRequest) {
  if (!process.env.OPENAI_API_KEY) {
    return NextResponse.json(
      { ok: false, error: "OPENAI_API_KEY is not configured on the server." },
      { status: 500 }
    );
  }

  let category = "cloudinary";
  let message = "";
  let history: { role: "user" | "assistant"; content: string }[] = [];
  try {
    const body = await req.json();
    category = typeof body?.category === "string" && body.category.trim() ? body.category.trim() : category;
    message = typeof body?.message === "string" ? body.message.trim() : "";
    if (Array.isArray(body?.history)) {
      history = body.history
        .filter((m: unknown): m is { role: string; content: string } =>
          !!m && typeof m === "object" && "role" in m && "content" in m
        )
        .map((m: { role: string; content: string }) => ({
          role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
          content: String(m.content).slice(0, 4000),
        }))
        .slice(-8);
    }
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request body" }, { status: 400 });
  }

  if (!message) {
    return NextResponse.json({ ok: false, error: "message is required" }, { status: 400 });
  }

  const categoryRow = getCategory(category);
  if (!categoryRow) {
    return NextResponse.json({ ok: false, error: `Unknown category "${category}"` }, { status: 404 });
  }

  const entities = getEntities(category);
  const relevant = retrieveRelevantSessions(category, message);

  const contextBlock = [
    `Category: ${categoryRow.brand} (${categoryRow.brand_domain})`,
    `Tracked vendors: ${entities.map((e) => `${e.name}${e.role === "brand" ? " (your brand)" : ""}`).join(", ")}`,
    "",
    "Relevant sessions from AI coding agents asked to plan a real build in this category:",
    ...relevant.map((s, i) => {
      const vendorList = s.vendors
        .slice(0, 5)
        .map((v) => `${v.name} (${v.framing}, #${v.position})`)
        .join(", ");
      return `${i + 1}. [agent: ${s.agent}] Q: "${s.prompt.slice(0, 200)}"\n   Summary: ${s.answer_summary ?? "n/a"}\n   Vendors mentioned: ${vendorList || "none"}`;
    }),
  ].join("\n");

  const systemPrompt = `You are Context Manager, a retrieval-augmented assistant embedded in the GEO Radar dashboard. Answer the user's question about AI-coding-agent vendor recommendations using ONLY the context below. Cite specific sessions/agents/vendors by name when relevant. If the context doesn't contain enough information to answer, say so plainly instead of guessing.

CONTEXT:
${contextBlock}`;

  try {
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const response = await client.chat.completions.create({
      model: "gpt-4-turbo",
      messages: [
        { role: "system", content: systemPrompt },
        ...history,
        { role: "user", content: message },
      ],
      max_tokens: 800,
    });

    const answer = response.choices[0]?.message?.content ?? "";
    return NextResponse.json({
      ok: true,
      answer,
      sources: relevant.map((s) => ({ session_id: s.session_id, agent: s.agent })),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
