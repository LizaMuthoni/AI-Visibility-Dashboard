// POST /api/context-manager - RAG chatbox backend. Retrieves the current
// category's sessions/entities/metrics relevant to the user's question, then
// asks an LLM to answer grounded in that context. Powers both the Context
// Manager page and the Overview page's cross-section chatbox.
import { NextRequest, NextResponse } from "next/server";
import { getCategory, getEntities, getSessionsForContext, getFixes } from "@/lib/queries";
import { getOverview, getAgents, getVisibility, getSources } from "@/lib/metrics";
import { getEnv } from "@/lib/env";
import { getOpenRouterClientForCategory, DEFAULT_OPENROUTER_MODEL, OPENROUTER_MODELS } from "@/lib/openrouter";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";
import { exportReportToGoogleSheets, exportReportToAirtable } from "@/lib/reportExport";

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

/** Reads a category's "Build Agent" custom persona/model (see
 *  app/api/agents/custom/route.ts), if one has been configured - null
 *  otherwise, including when Supabase isn't set up or the migration hasn't
 *  been run yet, so this is always a safe no-op fallback. */
async function getClientAgentConfig(category: string): Promise<{ name: string; persona: string; model: string | null } | null> {
  if (!getEnv("SUPABASE_URL") || !getEnv("SUPABASE_SERVICE_ROLE_KEY")) return null;
  try {
    const { getClientAgent } = await import("@/lib/supabase");
    return await getClientAgent(category);
  } catch {
    return null;
  }
}

/** Naive keyword-overlap retrieval - scores each session by how many of the
 *  question's keywords appear in its prompt/answer/vendor names, no vector
 *  index required given the small per-category session counts. */
function retrieveRelevantSessions(category: string, question: string, limit = 8) {
  return getSessionsForContext(category).then((sessions) => {
    const keywords = keywordsOf(question);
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
  });
}

export async function POST(req: NextRequest) {
  if (!getEnv("OPENROUTER_API_KEY")) {
    return NextResponse.json(
      { ok: false, error: "OPENROUTER_API_KEY is not configured on the server." },
      { status: 500 }
    );
  }

  let requestedCategory = "cloudinary";
  let message = "";
  let sessionId: string | null = null;
  let history: { role: "user" | "assistant"; content: string }[] = [];
  try {
    const body = await req.json();
    requestedCategory = typeof body?.category === "string" && body.category.trim() ? body.category.trim() : requestedCategory;
    message = typeof body?.message === "string" ? body.message.trim() : "";
    sessionId = typeof body?.sessionId === "string" && body.sessionId.trim() ? body.sessionId.trim() : null;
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

  let category: string;
  const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (bearer) {
    // VS Code (or any HTTP client) authenticating with a personal access
    // token generated via Connect Tools -> VS Code, instead of a browser
    // session cookie - see /api/integrations/vscode/token.
    const { getCategoryByVscodeToken } = await import("@/lib/supabase");
    const tokenCategory = await getCategoryByVscodeToken(bearer);
    if (!tokenCategory) {
      return NextResponse.json({ ok: false, error: "Invalid or revoked token" }, { status: 401 });
    }
    category = tokenCategory;
  } else {
    try {
      category = await requireCategory(requestedCategory);
    } catch (err) {
      const auth = authErrorResponse(err);
      return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
    }
  }

  const categoryRow = await getCategory(category);
  if (!categoryRow) {
    return NextResponse.json({ ok: false, error: `Unknown category "${category}"` }, { status: 404 });
  }

  // "Export a report" is handled before any LLM call - it's a deterministic
  // action (not a question to answer), and keeping it LLM-free means it
  // keeps working even if the OpenRouter key is rate/cost-limited.
  const lowerMessage0 = message.toLowerCase();
  const actionVerb = /\b(export|download|send me|give me|get me|can i get|i need|i want|generate|create|pull)\b/;
  const sheetsIntent =
    /\b(sheets?|spreadsheet)\b/.test(lowerMessage0) &&
    !/\bairtable\b/.test(lowerMessage0) &&
    (actionVerb.test(lowerMessage0) || /\bconnect\b/.test(lowerMessage0));
  const airtableIntent = /\bairtable\b/.test(lowerMessage0) && (actionVerb.test(lowerMessage0) || /\bconnect\b/.test(lowerMessage0));
  const exportIntent = !sheetsIntent && !airtableIntent && /\breport\b/.test(lowerMessage0) && actionVerb.test(lowerMessage0);

  async function saveExportTurn(replyText: string) {
    let resolvedSessionId = sessionId;
    try {
      if (getEnv("SUPABASE_URL") && getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
        const supabaseModule = await import("@/lib/supabase");
        if (!resolvedSessionId) {
          resolvedSessionId = await supabaseModule.createChatSession(category, message.slice(0, 60));
        }
        await supabaseModule.appendChatMessage(resolvedSessionId, "user", message);
        await supabaseModule.appendChatMessage(resolvedSessionId, "assistant", replyText);
        await supabaseModule.touchChatSession(resolvedSessionId);
      }
    } catch {
      // Non-fatal - the result still works without chat history saved.
    }
    return resolvedSessionId;
  }

  if (sheetsIntent) {
    const result = await exportReportToGoogleSheets(category);
    if (result.ok) {
      const resolvedSessionId = await saveExportTurn("Your report is in Google Sheets now.");
      return NextResponse.json({
        ok: true,
        answer: "Your report is ready in Google Sheets - open it below.",
        sources: [],
        sessionId: resolvedSessionId,
        report: { url: result.url, label: "Open Google Sheet" },
      });
    }
    if (result.connectUrl) {
      const resolvedSessionId = await saveExportTurn("Google Sheets isn't connected yet for this category.");
      return NextResponse.json({
        ok: true,
        answer: "This category hasn't connected Google Sheets yet - connect it below, then ask again.",
        sources: [],
        sessionId: resolvedSessionId,
        report: { url: result.connectUrl, label: "Connect Google Sheets" },
      });
    }
    return NextResponse.json({ ok: false, error: result.error || "Failed to export to Google Sheets" }, { status: 500 });
  }

  if (airtableIntent) {
    const result = await exportReportToAirtable(category);
    if (result.ok) {
      const resolvedSessionId = await saveExportTurn("Your report is in Airtable now.");
      return NextResponse.json({
        ok: true,
        answer: "Your report is ready in Airtable - open the base below.",
        sources: [],
        sessionId: resolvedSessionId,
        report: { url: result.url, label: "Open Airtable base" },
      });
    }
    const resolvedSessionId = await saveExportTurn(
      result.needsConnect ? "Airtable isn't connected yet for this category." : "Failed to export to Airtable."
    );
    return NextResponse.json({
      ok: true,
      answer: result.needsConnect
        ? "This category hasn't connected Airtable yet - connect it from Connect Tools (paste a Personal Access Token and base id), then ask again."
        : `Couldn't export to Airtable: ${result.error}`,
      sources: [],
      sessionId: resolvedSessionId,
    });
  }

  if (exportIntent) {
    const format = /\bpdf\b/.test(lowerMessage0) ? "pdf" : "csv";
    const reportUrl = `/api/export/report?category=${encodeURIComponent(category)}&format=${format}`;
    const resolvedSessionId = await saveExportTurn("Here's your report, ready to download.");
    return NextResponse.json({
      ok: true,
      answer: `Here's your report, ready to download - it covers the overview, vendor visibility, top sources, fix list, and test results.`,
      sources: [],
      sessionId: resolvedSessionId,
      report: { url: reportUrl, label: format === "pdf" ? "Download report (PDF)" : "Download report (CSV)" },
    });
  }

  const [entities, relevant, overview, agentBreakdown, visibilityFull, sourcesFull, fixesFull, clientAgent] = await Promise.all([
    getEntities(category),
    retrieveRelevantSessions(category, message),
    getOverview(category),
    getAgents(category),
    getVisibility(category),
    getSources(category),
    getFixes(category),
    getClientAgentConfig(category),
  ]);
  const visibility = visibilityFull.slice(0, 8);
  const topSources = sourcesFull.slice(0, 8);
  const fixes = fixesFull.slice(0, 5);

  const contextBlock = [
    `Category: ${categoryRow.brand} (${categoryRow.brand_domain})`,
    `Tracked vendors: ${entities.map((e) => `${e.name}${e.role === "brand" ? " (your brand)" : ""}`).join(", ")}`,
    "",
    overview
      ? `Overview: brand installed first ${Math.round(overview.brand_first_pct * 100)}%, brand seen ${Math.round(overview.brand_seen_pct * 100)}%, ${overview.n_sessions} sessions across ${overview.n_questions} buyer questions, ${overview.n_sites_read} distinct sites read.`
      : "",
    agentBreakdown.length > 0
      ? `Agents (Agents page): ${agentBreakdown.map((a) => `${a.agent}: ${a.count} sessions`).join(", ")}`
      : "",
    visibility.length > 0
      ? `Competitors ranking (Competitors page, by share of voice): ${visibility.map((v) => `${v.name} (first ${Math.round(v.first_pct * 100)}%, seen ${Math.round(v.seen_pct * 100)}%)`).join(", ")}`
      : "",
    topSources.length > 0
      ? `Top sources (Sources/Pages pages): ${topSources.map((s) => `${s.domain} (${Math.round(s.pct_sessions * 100)}% of sessions)`).join(", ")}`
      : "",
    fixes.length > 0
      ? `Fix list (Fix list page): ${fixes.map((f) => `#${f.rank} ${f.title}`).join("; ")}`
      : "",
    "",
    "Relevant sessions from AI coding agents asked to plan a real build in this category (Sessions/Prompts pages):",
    ...relevant.map((s, i) => {
      const vendorList = s.vendors
        .slice(0, 5)
        .map((v) => `${v.name} (${v.framing}, #${v.position})`)
        .join(", ");
      return `${i + 1}. [agent: ${s.agent}] Q: "${s.prompt.slice(0, 200)}"\n   Summary: ${s.answer_summary ?? "n/a"}\n   Vendors mentioned: ${vendorList || "none"}`;
    }),
  ]
    .filter(Boolean)
    .join("\n");

  const systemPrompt = `You are Context Manager, a retrieval-augmented assistant embedded in the Agent Squared dashboard. Answer the user's question using ONLY the context below, which spans the Overview, Agents, Prompts, Competitors, Sources, Pages, Fix list, and Sessions views for this category. Cite specific sessions/agents/vendors by name when relevant. If the context doesn't contain enough information to answer, say so plainly instead of guessing.${clientAgent ? `

Additional persona/instructions configured for this client ("${clientAgent.name}") - follow these on top of the rules above:
${clientAgent.persona}` : ""}

CONTEXT:
${contextBlock}`;

  // "Command center": a chat message can also trigger running a fix or
  // pulling up a chart, not just asking a question - see client feedback
  // item 2 ("run the fixes from the chat; bring up the graphs").
  const lowerMessage = message.toLowerCase();
  const chartIntent = /\b(visibility|competitor|vendor|chart|graph|rank|compare|installed)\b/.test(lowerMessage);
  const chart =
    chartIntent && visibilityFull.length > 0
      ? {
          title: "Installed-first rate by vendor",
          bars: visibilityFull.slice(0, 6).map((v) => ({
            label: v.name,
            value: Math.round(v.first_pct * 100),
            highlight: v.entity_id === overview?.brand_entity_id,
          })),
        }
      : null;

  const actionIntent = /\b(run|apply|draft|work on|put (an )?agent on)\b/.test(lowerMessage);
  let matchedFix: (typeof fixesFull)[number] | null = null;
  if (actionIntent && fixesFull.length > 0) {
    const kws = keywordsOf(message);
    let bestScore = 0;
    for (const f of fixesFull) {
      const text = `${f.title} ${f.action} ${f.why ?? ""}`.toLowerCase();
      const score = kws.reduce((n, k) => n + (text.includes(k) ? 1 : 0), 0);
      if (score > bestScore) {
        bestScore = score;
        matchedFix = f;
      }
    }
  }

  try {
    const client = await getOpenRouterClientForCategory(category);
    const model =
      clientAgent?.model && clientAgent.model in OPENROUTER_MODELS
        ? OPENROUTER_MODELS[clientAgent.model as keyof typeof OPENROUTER_MODELS]
        : DEFAULT_OPENROUTER_MODEL;
    const response = await client.chat.completions.create({
      model,
      messages: [
        { role: "system", content: systemPrompt },
        ...history,
        { role: "user", content: message },
      ],
      max_tokens: 800,
    });

    const answer = response.choices[0]?.message?.content ?? "";
    const sources = relevant.map((s) => ({ session_id: s.session_id, agent: s.agent }));

    let fixAction: { title: string; draft: string } | null = null;
    if (matchedFix) {
      try {
        const sourceList = matchedFix.model_urls
          .slice(0, 4)
          .map((u) => `- ${u.url}${u.note ? ` — ${u.note}` : ""}`)
          .join("\n");
        const draftPrompt = `You are a content/growth engineer drafting the actual replacement copy for a fix on ${categoryRow.brand}'s website.

Fix: ${matchedFix.title}
What to do: ${matchedFix.action}
${matchedFix.why ? `Why it matters: ${matchedFix.why}` : ""}
${sourceList ? `Sources to reference:\n${sourceList}` : ""}

Write the ready-to-paste content: a short headline, 2-4 sentences of body copy implementing the change, and (if relevant) a brief comparison table in markdown naming the specific competitors mentioned above. Be concrete and specific to this fix, not generic advice.`;
        const draftResponse = await client.chat.completions.create({
          model: DEFAULT_OPENROUTER_MODEL,
          messages: [{ role: "user", content: draftPrompt }],
          max_tokens: 700,
        });
        fixAction = { title: matchedFix.title, draft: draftResponse.choices[0]?.message?.content ?? "" };
      } catch {
        // Non-fatal - the main chat answer still succeeded without the fix draft.
      }
    }

    // Persist to Supabase (best-effort - chat still works if this fails).
    let resolvedSessionId = sessionId;
    try {
      if (getEnv("SUPABASE_URL") && getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
        const supabaseModule = await import("@/lib/supabase");
        if (!resolvedSessionId) {
          resolvedSessionId = await supabaseModule.createChatSession(category, message.slice(0, 60));
        }
        await supabaseModule.appendChatMessage(resolvedSessionId, "user", message);
        await supabaseModule.appendChatMessage(resolvedSessionId, "assistant", answer, sources);
        await supabaseModule.touchChatSession(resolvedSessionId);
      }
    } catch {
      // Non-fatal - the chat answer already succeeded.
    }

    return NextResponse.json({ ok: true, answer, sources, sessionId: resolvedSessionId, chart, fixAction });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
