// POST /api/context-manager - RAG chatbox backend. Retrieves the current
// category's sessions/entities/metrics relevant to the user's question, then
// asks an LLM to answer grounded in that context. Powers both the Context
// Manager page and the Overview page's cross-section chatbox.
import { DEFAULT_CATEGORY } from "@/lib/defaultCategory";
import { considered } from "@/lib/outcomes";
import { realBuildsLine } from "@/lib/mcpOutput";
import { NextRequest, NextResponse } from "next/server";
import { getCategory, getEntities, getSessionsForContext, getFixes } from "@/lib/queries";
import { getOverview, getAgents, getVisibility, getSources } from "@/lib/metrics";
import { currentGroup } from "@/lib/agentGroupServer";
import { GROUP_LABELS } from "@/lib/agentGroup";
import { getAgentTier, type AgentTier } from "@/lib/agents";
import { getEnv } from "@/lib/env";
import { DEFAULT_OPENROUTER_MODEL, OPENROUTER_MODELS } from "@/lib/openrouter";
import { getTextLlmForCategory, platformLlmMissingKey } from "@/lib/llm";
import { requireCategory, authErrorResponse, requireSession } from "@/lib/auth/session";
import { requestAction } from "@/lib/actionService";
import type { ActionActor } from "@/lib/actionAudit";
import { buildAuthorizeUrl, isProviderConfigured } from "@/lib/integrations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every success response (streamed LLM answer or an instant deterministic
 *  one like an export) is served as newline-delimited JSON so the client
 *  can use one code path for both: instant paths write a single "final"
 *  line with the full answer; the LLM path writes "token" lines as they
 *  arrive, then a "final" line with just the metadata (sources/chart/
 *  sessionId/etc, no `answer` - the content was already streamed). */
function ndjsonResponse(build: (write: (obj: Record<string, unknown>) => void) => Promise<void>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const write = (obj: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(obj)}\n`));
      };
      try {
        await build(write);
      } catch (err) {
        write({ type: "error", error: err instanceof Error ? err.message : String(err) });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache" },
  });
}

/** Wraps an already-known, non-streamed answer (exports, connect prompts,
 *  errors) in the same ndjsonResponse shape as the LLM path, so the client
 *  only ever needs one parser. */
function instantResponse(payload: Record<string, unknown>): Response {
  return ndjsonResponse(async (write) => write({ type: "final", ...payload }));
}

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

/** Reads one of this category's "Build Agent" custom personas by id (see
 *  app/api/agents/custom/route.ts) - null if no agentId was given, the
 *  agent doesn't exist/belong to another category, or Supabase isn't set
 *  up, so this is always a safe no-op fallback to the default assistant. */
async function getActiveAgent(category: string, agentId: string | null): Promise<{ name: string; persona: string; model: string | null } | null> {
  if (!agentId || !getEnv("SUPABASE_URL") || !getEnv("SUPABASE_SERVICE_ROLE_KEY")) return null;
  try {
    const { getClientAgentById } = await import("@/lib/supabase");
    const agent = await getClientAgentById(agentId);
    if (!agent) return null;
    return agent;
  } catch {
    return null;
  }
}

/** Cross-session "memory" (tone, which competitors matter most) that every
 *  answer in this category takes into account, independent of which agent
 *  (if any) is active - null if never configured. */
async function getPreferences(category: string): Promise<{ tone: string | null; priority_competitors: string | null; notes: string | null } | null> {
  if (!getEnv("SUPABASE_URL") || !getEnv("SUPABASE_SERVICE_ROLE_KEY")) return null;
  try {
    const { getCategoryPreferences } = await import("@/lib/supabase");
    return await getCategoryPreferences(category);
  } catch {
    return null;
  }
}

/** Naive keyword-overlap retrieval - scores each session by how many of the
 *  question's keywords appear in its prompt/answer/vendor names, no vector
 *  index required given the small per-category session counts. */
function retrieveRelevantSessions(category: string, question: string, group?: AgentTier, limit = 8) {
  return getSessionsForContext(category).then((all) => {
    const sessions = group ? all.filter((s) => getAgentTier(s.agent) === group) : all;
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
  let requestedCategory: string = DEFAULT_CATEGORY;
  let message = "";
  let sessionId: string | null = null;
  let agentId: string | null = null;
  let projectId: string | null = null;
  let history: { role: "user" | "assistant"; content: string }[] = [];
  try {
    const body = await req.json();
    requestedCategory = typeof body?.category === "string" && body.category.trim() ? body.category.trim() : requestedCategory;
    message = typeof body?.message === "string" ? body.message.trim() : "";
    sessionId = typeof body?.sessionId === "string" && body.sessionId.trim() ? body.sessionId.trim() : null;
    agentId = typeof body?.agentId === "string" && body.agentId.trim() ? body.agentId.trim() : null;
    projectId = typeof body?.projectId === "string" && body.projectId.trim() ? body.projectId.trim() : null;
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
  let actionActor: ActionActor;
  let assistantRequest = false;
  // Set for browser sessions only: answers follow the Coding agents / AI models switch. Token clients stay pooled.
  let dataGroup: AgentTier | undefined;
  const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (bearer) {
    // VS Code (or any HTTP client) authenticating with a personal access
    // token generated via Connect Tools -> VS Code, instead of a browser
    // session cookie - see /api/integrations/vscode/token.
    const { getIssuedToken } = await import("@/lib/supabase");
    const issued = await getIssuedToken("vscode", bearer);
    if (!issued) {
      return NextResponse.json({ ok: false, error: "Invalid or revoked token" }, { status: 401 });
    }
    category = issued.category;
    actionActor = { id: issued.tokenId, role: "assistant", category, label: "VS Code token" };
    assistantRequest = true;
  } else {
    try {
      category = await requireCategory(requestedCategory);
      const session = await requireSession();
      actionActor = { id: session.userId, role: session.role, category: session.category, label: session.email };
      dataGroup = await currentGroup();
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
  // keeps working even if the platform's LLM key is missing or rate/cost-limited.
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
          resolvedSessionId = await supabaseModule.createChatSession(category, message.slice(0, 60), {
            agentId: agentId ?? undefined,
            projectId: projectId ?? undefined,
          });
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
    if (!isProviderConfigured("google_sheets")) {
      return NextResponse.json({ ok: false, error: "Google Sheets export isn't configured on the server yet." }, { status: 500 });
    }
    const supabaseModule = await import("@/lib/supabase");
    const tokens = await supabaseModule.getIntegrationTokens(category, "google_sheets");
    if (!tokens) {
      const resolvedSessionId = await saveExportTurn("Your report is in Google Sheets now.");
      return instantResponse({
        answer: "This category hasn't connected Google Sheets yet - connect it below, then ask again.",
        sources: [],
        sessionId: resolvedSessionId,
        report: { url: buildAuthorizeUrl("google_sheets", category), label: "Connect Google Sheets" },
      });
    }
    const result = await requestAction({ category, actionType: "google_sheets_export", payload: {}, actor: actionActor, forceApproval: assistantRequest });
    if (result.pending) {
      const resolvedSessionId = await saveExportTurn("Your Google Sheets export is awaiting approval.");
      return instantResponse({
        answer: "The Google Sheets export request is waiting for an authorized human approver.",
        sources: [],
        sessionId: resolvedSessionId,
        report: { url: `/approvals?category=${encodeURIComponent(category)}`, label: "Review approval" },
      });
    }
    if (result.request.state !== "succeeded") return NextResponse.json({ ok: false, error: String(result.request.execution_result?.error ?? "Google Sheets export failed") }, { status: 500 });
    const resolvedSessionId = await saveExportTurn("Your report is in Google Sheets now.");
    return instantResponse({ answer: "Your report is ready in Google Sheets - open it below.", sources: [], sessionId: resolvedSessionId, report: { url: result.request.external_reference?.url, label: "Open Google Sheet" } });
  }

  if (airtableIntent) {
    const supabaseModule = await import("@/lib/supabase");
    const tokens = await supabaseModule.getIntegrationTokens(category, "airtable");
    if (!tokens) {
      const resolvedSessionId = await saveExportTurn("Airtable isn't connected yet for this category.");
      return instantResponse({ answer: "This category hasn't connected Airtable yet - connect it from Connect Tools, then ask again.", sources: [], sessionId: resolvedSessionId });
    }
    const result = await requestAction({ category, actionType: "airtable_export", payload: {}, actor: actionActor, forceApproval: assistantRequest });
    if (result.pending) {
      const resolvedSessionId = await saveExportTurn("Your Airtable export is awaiting approval.");
      return instantResponse({ answer: "The Airtable export request is waiting for an authorized human approver.", sources: [], sessionId: resolvedSessionId, report: { url: `/approvals?category=${encodeURIComponent(category)}`, label: "Review approval" } });
    }
    if (result.request.state === "succeeded") {
      const resolvedSessionId = await saveExportTurn("Your report is in Airtable now.");
      return instantResponse({
        answer: "Your report is ready in Airtable - open the base below.",
        sources: [],
        sessionId: resolvedSessionId,
        report: { url: result.request.external_reference?.url, label: "Open Airtable base" },
      });
    }
    const resolvedSessionId = await saveExportTurn("Failed to export to Airtable.");
    return instantResponse({
      answer: `Couldn't export to Airtable: ${String(result.request.execution_result?.error ?? "unknown error")}`,
      sources: [],
      sessionId: resolvedSessionId,
    });
  }

  if (exportIntent) {
    const format = /\bpdf\b/.test(lowerMessage0) ? "pdf" : "csv";
    const reportUrl = `/api/export/report?category=${encodeURIComponent(category)}&format=${format}`;
    const resolvedSessionId = await saveExportTurn("Here's your report, ready to download.");
    return instantResponse({
      answer: `Here's your report, ready to download - it covers the overview, vendor visibility, top sources, fix list, and test results.`,
      sources: [],
      sessionId: resolvedSessionId,
      report: { url: reportUrl, label: format === "pdf" ? "Download report (PDF)" : "Download report (CSV)" },
    });
  }

  const [entities, relevant, overview, agentBreakdown, visibilityFull, sourcesFull, fixesFull, activeAgent, preferences] = await Promise.all([
    getEntities(category),
    retrieveRelevantSessions(category, message, dataGroup),
    getOverview(category, dataGroup),
    getAgents(category).then((a) => (dataGroup ? a.filter((x) => getAgentTier(x.agent) === dataGroup) : a)),
    getVisibility(category, dataGroup),
    getSources(category, dataGroup),
    getFixes(category),
    getActiveAgent(category, agentId),
    getPreferences(category),
  ]);
  const visibility = visibilityFull.slice(0, 8);
  const topSources = sourcesFull.slice(0, 8);
  const fixes = fixesFull.slice(0, 5);

  const contextBlock = [
    `Category: ${categoryRow.brand} (${categoryRow.brand_domain})`,
    dataGroup ? `Data scope: ${GROUP_LABELS[dataGroup]} only (the group the user is viewing).` : "",
    `Tracked vendors: ${entities.map((e) => `${e.name}${e.role === "brand" ? " (your brand)" : ""}`).join(", ")}`,
    "",
    overview
      ? `Overview: brand installed ${Math.round(overview.brand_first_pct * 100)}%, brand considered ${Math.round(considered(overview.brand_seen_pct, overview.brand_first_pct) * 100)}%, ${overview.n_sessions} sessions across ${overview.n_questions} developer prompts, ${overview.n_sites_read} distinct sites read.${realBuildsLine(overview.measured_installs)}`
      : "",
    agentBreakdown.length > 0
      ? `Agents (Agents page): ${agentBreakdown.map((a) => `${a.agent}: ${a.count} sessions`).join(", ")}`
      : "",
    visibility.length > 0
      ? `Competitors ranking (Competitors page, by share of voice): ${visibility.map((v) => `${v.name} (installed ${Math.round(v.first_pct * 100)}%, considered ${Math.round(considered(v.seen_pct, v.first_pct) * 100)}%)`).join(", ")}`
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

  const systemPrompt = `You are Context Manager, a retrieval-augmented assistant embedded in the AgentSq dashboard. Answer the user's question using ONLY the context below, which spans the Overview, Agents, Prompts, Competitors, Sources, Pages, Fix list, and Sessions views for this category. When you use information from one of the numbered sessions in the "Relevant sessions" list below, cite it inline with its number in square brackets, e.g. "Cloudinary wins this question [2]." If the context doesn't contain enough information to answer, say so plainly instead of guessing.${activeAgent ? `

You are currently acting as the custom agent "${activeAgent.name}" - follow these additional instructions on top of the rules above:
${activeAgent.persona}` : ""}${preferences && (preferences.tone || preferences.priority_competitors || preferences.notes) ? `

Team preferences for this category (apply to every answer):${preferences.tone ? `\nTone: ${preferences.tone}` : ""}${preferences.priority_competitors ? `\nPrioritize discussing these competitors when relevant: ${preferences.priority_competitors}` : ""}${preferences.notes ? `\nOther notes: ${preferences.notes}` : ""}` : ""}

CONTEXT:
${contextBlock}`;

  // "Command center": a chat message can also trigger running a fix or
  // pulling up a chart, not just asking a question - see client feedback
  // item 2 ("run the fixes from the chat; bring up the graphs").
  const lowerMessage = message.toLowerCase();
  const chartIntent = /\b(visibility|competitor|vendor|chart|graph|rank|compare|installed|considered|recommended)\b/.test(lowerMessage);
  const chart =
    chartIntent && visibilityFull.length > 0
      ? {
          title: "Installed rate by vendor",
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

  // The platform's key (OpenRouter, or Claude for the clients in PLATFORM_LLM_CLAUDE)
  // is checked here, after the LLM-free actions above.
  const missingKey = platformLlmMissingKey(category);
  if (missingKey) return NextResponse.json({ ok: false, error: missingKey }, { status: 500 });

  try {
    const llm = await getTextLlmForCategory(category);
    const model =
      activeAgent?.model && activeAgent.model in OPENROUTER_MODELS
        ? OPENROUTER_MODELS[activeAgent.model as keyof typeof OPENROUTER_MODELS]
        : DEFAULT_OPENROUTER_MODEL;

    const sources = relevant.map((s, i) => ({ n: i + 1, session_id: s.session_id, agent: s.agent }));

    return ndjsonResponse(async (write) => {
      const completionStream = llm.stream({
        system: systemPrompt,
        messages: [...history, { role: "user", content: message }],
        maxTokens: 800,
        openRouterModel: model,
      });

      let answer = "";
      for await (const delta of completionStream) {
        answer += delta;
        write({ type: "token", value: delta });
      }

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
          const draft = await llm.complete({ messages: [{ role: "user", content: draftPrompt }], maxTokens: 700 });
          fixAction = { title: matchedFix.title, draft };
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
            resolvedSessionId = await supabaseModule.createChatSession(category, message.slice(0, 60), {
              agentId: agentId ?? undefined,
              projectId: projectId ?? undefined,
            });
          }
          await supabaseModule.appendChatMessage(resolvedSessionId, "user", message);
          await supabaseModule.appendChatMessage(resolvedSessionId, "assistant", answer, sources);
          await supabaseModule.touchChatSession(resolvedSessionId);
        }
      } catch {
        // Non-fatal - the chat answer already succeeded.
      }

      write({ type: "final", sources, sessionId: resolvedSessionId, chart, fixAction });
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
