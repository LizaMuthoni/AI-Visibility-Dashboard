// Tool definitions + handlers for the MCP server (app/api/mcp/route.ts).
// Deliberately self-contained rather than importing logic out of
// app/api/context-manager/route.ts or app/api/fixes/draft/route.ts - those
// are already complex (streaming, export intents, fix-drafting detection)
// and this keeps the blast radius of a net-new, external-facing surface
// small, at the cost of a little duplication of the RAG/draft prompts.
import { getCategory, getEntities, getSessionsForContext, getFixes, type FixRow, type ContextSession } from "@/lib/queries";
import { getOverview, getAgents, getVisibility, getSources } from "@/lib/metrics";
import { getOpenRouterClientForCategory, DEFAULT_OPENROUTER_MODEL } from "@/lib/openrouter";
import { getEnv } from "@/lib/env";

export interface McpToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpToolResult {
  content: { type: "text"; text: string }[];
  isError?: boolean;
}

/** Tools that make their own OpenRouter call (real $ per call, not just a
 *  Supabase read) - app/api/mcp/route.ts applies a tighter hourly rate
 *  limit to these on top of the per-minute cap every tool gets. */
export const MCP_EXPENSIVE_TOOLS = new Set(["ask_agent_squared", "draft_fix_content"]);

/** A short, truncated description of a tool call for the usage log (see
 *  lib/supabase.ts's logMcpUsage) - never the full LLM answer, just enough
 *  to know what kind of thing was asked. */
export function describeMcpToolCall(name: string, args: Record<string, unknown>): string | null {
  const text =
    (typeof args.question === "string" && args.question) ||
    (typeof args.query === "string" && args.query) ||
    (typeof args.fixTitle === "string" && args.fixTitle) ||
    null;
  return text ? `${name}: ${text}` : name;
}


const VALID_STATUSES = ["open", "in_progress", "done", "ignored"] as const;
const MIN_NOTE_LENGTH = 8;

export const MCP_TOOLS: McpToolDef[] = [
  {
    name: "get_visibility_overview",
    description:
      "Get this brand's overall AI-visibility stats: how often AI coding agents install it first vs merely mention it, and session/question counts.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "list_competitors",
    description: "List tracked vendors ranked by share of voice - installed-first % and seen %.",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "number", description: "Max rows to return, default 10" } },
      additionalProperties: false,
    },
  },
  {
    name: "search_sessions",
    description:
      "Keyword-search past AI coding agent sessions (real buyer questions) for ones relevant to a topic, with which vendors were mentioned and how.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Topic/keywords to search for" },
        limit: { type: "number", description: "Max sessions to return, default 8" },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "list_fixes",
    description: "List actionable visibility fixes for this brand, optionally filtered by status.",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: [...VALID_STATUSES] },
        limit: { type: "number", description: "Max rows to return, default 20" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_fix_detail",
    description: "Get full detail for one fix by its title: what to do, why, sources, current status, and status-change history.",
    inputSchema: {
      type: "object",
      properties: { fixTitle: { type: "string" } },
      required: ["fixTitle"],
      additionalProperties: false,
    },
  },
  {
    name: "ask_agent_squared",
    description:
      "Ask Agent Squared's own retrieval-augmented assistant a free-form question, grounded in this category's real sessions, metrics, and fix list.",
    inputSchema: {
      type: "object",
      properties: { question: { type: "string" } },
      required: ["question"],
      additionalProperties: false,
    },
  },
  {
    name: "draft_fix_content",
    description: "Have an LLM draft ready-to-paste replacement website copy for a fix, grounded in its sources.",
    inputSchema: {
      type: "object",
      properties: {
        fixTitle: { type: "string" },
        feedback: { type: "string", description: "Optional extra instructions to steer the draft" },
      },
      required: ["fixTitle"],
      additionalProperties: false,
    },
  },
  {
    name: "update_fix_status",
    description:
      "Change a fix's status. Moving to in_progress or done requires a real note of at least 8 characters describing the work - same rule enforced in the dashboard UI. Optionally also set changeState to draft_returned (a proposed change was produced) or implemented (the change has actually shipped) - distinct from status, which only tracks the open/in_progress/done/ignored workflow state.",
    inputSchema: {
      type: "object",
      properties: {
        fixTitle: { type: "string" },
        status: { type: "string", enum: [...VALID_STATUSES] },
        note: { type: "string" },
        changeState: { type: "string", enum: ["draft_returned", "implemented"] },
      },
      required: ["fixTitle", "status"],
      additionalProperties: false,
    },
  },
  {
    name: "request_outbound_action",
    description: "Request an outbound action such as a report export, Slack message, or GitHub issue. This only creates an approval request; a permitted human must approve it before execution.",
    inputSchema: {
      type: "object",
      properties: {
        actionType: { type: "string", enum: ["github_issue", "google_sheets_export", "airtable_export", "slack_message"] },
        fixTitle: { type: "string" },
        payload: { type: "object", description: "Action-specific content. Exports accept an empty object; Slack requires text; GitHub issue requires title and body." },
      },
      required: ["actionType", "payload"],
      additionalProperties: false,
    },
  },
];

function textResult(text: string): McpToolResult {
  return { content: [{ type: "text", text }] };
}

function errorResult(message: string): McpToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

function clampLimit(value: unknown, fallback: number, max: number): number {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : fallback;
  return Math.min(Math.max(n, 1), max);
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

/** Same naive keyword-overlap retrieval as app/api/context-manager/route.ts -
 *  duplicated rather than imported, see file header. */
function rankSessions(sessions: ContextSession[], query: string, limit: number): ContextSession[] {
  const keywords = keywordsOf(query);
  if (keywords.length === 0) return sessions.slice(0, limit);
  const scored = sessions.map((s) => {
    const haystack = new Set(keywordsOf(`${s.prompt} ${s.answer_summary ?? ""} ${s.vendors.map((v) => v.name).join(" ")}`));
    const score = keywords.reduce((n, kw) => n + (haystack.has(kw) ? 1 : 0), 0);
    return { session: s, score };
  });
  scored.sort((a, b) => b.score - a.score);
  const withMatches = scored.filter((s) => s.score > 0);
  return (withMatches.length > 0 ? withMatches : scored).slice(0, limit).map((s) => s.session);
}

function summarizeFix(f: FixRow) {
  return {
    rank: f.rank,
    title: f.title,
    action: f.action,
    why: f.why,
    status: f.status,
    placement: f.placement,
    uplift_estimate: f.uplift_estimate,
    execution_route: f.execution_route,
    change_state: f.change_state,
  };
}

async function getPreferencesSafe(category: string): Promise<{ tone: string | null; priority_competitors: string | null; notes: string | null } | null> {
  if (!getEnv("SUPABASE_URL") || !getEnv("SUPABASE_SERVICE_ROLE_KEY")) return null;
  try {
    const { getCategoryPreferences } = await import("@/lib/supabase");
    return await getCategoryPreferences(category);
  } catch {
    return null;
  }
}

async function answerWithRag(category: string, question: string): Promise<string> {
  const categoryRow = await getCategory(category);
  if (!categoryRow) throw new Error(`Unknown category "${category}"`);

  const [entities, sessions, overview, agentBreakdown, visibilityFull, sourcesFull, fixesFull, preferences] = await Promise.all([
    getEntities(category),
    getSessionsForContext(category),
    getOverview(category),
    getAgents(category),
    getVisibility(category),
    getSources(category),
    getFixes(category),
    getPreferencesSafe(category),
  ]);
  const relevant = rankSessions(sessions, question, 8);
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
    agentBreakdown.length > 0 ? `Agents: ${agentBreakdown.map((a) => `${a.agent}: ${a.count} sessions`).join(", ")}` : "",
    visibility.length > 0
      ? `Competitors ranking: ${visibility.map((v) => `${v.name} (first ${Math.round(v.first_pct * 100)}%, seen ${Math.round(v.seen_pct * 100)}%)`).join(", ")}`
      : "",
    topSources.length > 0 ? `Top sources: ${topSources.map((s) => `${s.domain} (${Math.round(s.pct_sessions * 100)}% of sessions)`).join(", ")}` : "",
    fixes.length > 0 ? `Fix list: ${fixes.map((f) => `#${f.rank} ${f.title}`).join("; ")}` : "",
    "",
    "Relevant sessions from AI coding agents asked to plan a real build in this category:",
    ...relevant.map((s, i) => {
      const vendorList = s.vendors.slice(0, 5).map((v) => `${v.name} (${v.framing}, #${v.position})`).join(", ");
      return `${i + 1}. [agent: ${s.agent}] Q: "${s.prompt.slice(0, 200)}"\n   Summary: ${s.answer_summary ?? "n/a"}\n   Vendors mentioned: ${vendorList || "none"}`;
    }),
  ]
    .filter(Boolean)
    .join("\n");

  const systemPrompt = `You are Agent Squared's retrieval-augmented assistant, being called as a tool from an external LLM client (not the Agent Squared dashboard itself). Answer the question using ONLY the context below. If the context doesn't contain enough information, say so plainly instead of guessing.${
    preferences && (preferences.tone || preferences.priority_competitors || preferences.notes)
      ? `

Team preferences for this category (apply to the answer):${preferences.tone ? `\nTone: ${preferences.tone}` : ""}${preferences.priority_competitors ? `\nPrioritize discussing these competitors when relevant: ${preferences.priority_competitors}` : ""}${preferences.notes ? `\nOther notes: ${preferences.notes}` : ""}`
      : ""
  }

CONTEXT:
${contextBlock}`;

  const client = await getOpenRouterClientForCategory(category);
  const response = await client.chat.completions.create({
    model: DEFAULT_OPENROUTER_MODEL,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: question },
    ],
    max_tokens: 700,
  });
  return response.choices[0]?.message?.content ?? "No answer generated.";
}

async function draftFixContent(category: string, brand: string, fix: FixRow, feedback: string): Promise<string> {
  const sourceList = fix.model_urls
    .slice(0, 4)
    .map((s) => `- ${s.url}${s.note ? ` — ${s.note}` : ""}`)
    .join("\n");

  const prompt = `You are a content/growth engineer drafting the actual replacement copy for a fix on ${brand}'s website.

Fix: ${fix.title}
What to do: ${fix.action}
${fix.why ? `Why it matters: ${fix.why}` : ""}
${sourceList ? `Sources to reference:\n${sourceList}` : ""}
${feedback ? `Additional instructions: ${feedback}` : ""}

Write the ready-to-paste content: a short headline, 2-4 sentences of body copy implementing the change, and (if relevant) a brief comparison table in markdown naming the specific competitors mentioned above. Be concrete and specific to this fix, not generic advice.`;

  const client = await getOpenRouterClientForCategory(category);
  const response = await client.chat.completions.create({
    model: DEFAULT_OPENROUTER_MODEL,
    messages: [{ role: "user", content: prompt }],
    max_tokens: 700,
  });
  return response.choices[0]?.message?.content ?? "";
}

export async function callMcpTool(category: string, name: string, args: Record<string, unknown>, requesterId: string | null = null): Promise<McpToolResult> {
  try {
    switch (name) {
      case "get_visibility_overview": {
        const [categoryRow, overview] = await Promise.all([getCategory(category), getOverview(category)]);
        if (!overview) return textResult("No visibility data yet for this category.");
        return textResult(
          JSON.stringify(
            {
              brand: categoryRow?.brand,
              brand_installed_first_pct: Math.round(overview.brand_first_pct * 100),
              brand_seen_pct: Math.round(overview.brand_seen_pct * 100),
              sessions: overview.n_sessions,
              buyer_questions: overview.n_questions,
              distinct_sites_read: overview.n_sites_read,
            },
            null,
            2
          )
        );
      }

      case "list_competitors": {
        const limit = clampLimit(args.limit, 10, 50);
        const rows = (await getVisibility(category)).slice(0, limit);
        return textResult(
          JSON.stringify(
            rows.map((v) => ({ name: v.name, installed_first_pct: Math.round(v.first_pct * 100), seen_pct: Math.round(v.seen_pct * 100) })),
            null,
            2
          )
        );
      }

      case "search_sessions": {
        const query = typeof args.query === "string" ? args.query.trim() : "";
        if (!query) return errorResult("query is required");
        const limit = clampLimit(args.limit, 8, 20);
        const sessions = await getSessionsForContext(category);
        const matched = rankSessions(sessions, query, limit);
        return textResult(
          JSON.stringify(
            matched.map((s) => ({
              agent: s.agent,
              prompt: s.prompt,
              summary: s.answer_summary,
              vendors: s.vendors.map((v) => ({ name: v.name, framing: v.framing, position: v.position })),
            })),
            null,
            2
          )
        );
      }

      case "list_fixes": {
        const status = typeof args.status === "string" ? args.status : null;
        const limit = clampLimit(args.limit, 20, 50);
        let fixes = await getFixes(category);
        if (status) fixes = fixes.filter((f) => f.status === status);
        return textResult(JSON.stringify(fixes.slice(0, limit).map(summarizeFix), null, 2));
      }

      case "get_fix_detail": {
        const title = typeof args.fixTitle === "string" ? args.fixTitle.trim() : "";
        if (!title) return errorResult("fixTitle is required");
        const fixes = await getFixes(category);
        const fix = fixes.find((f) => f.title.toLowerCase() === title.toLowerCase());
        if (!fix) return errorResult(`No fix found titled "${title}"`);
        let history: unknown[] = [];
        try {
          const { getFixStatusHistory } = await import("@/lib/supabase");
          history = await getFixStatusHistory(category, fix.title);
        } catch {
          // fix_status_history table may not be migrated yet.
        }
        return textResult(JSON.stringify({ ...fix, history }, null, 2));
      }

      case "ask_agent_squared": {
        const question = typeof args.question === "string" ? args.question.trim() : "";
        if (!question) return errorResult("question is required");
        if (!getEnv("OPENROUTER_API_KEY")) return errorResult("OPENROUTER_API_KEY is not configured on the server.");
        return textResult(await answerWithRag(category, question));
      }

      case "draft_fix_content": {
        const title = typeof args.fixTitle === "string" ? args.fixTitle.trim() : "";
        if (!title) return errorResult("fixTitle is required");
        if (!getEnv("OPENROUTER_API_KEY")) return errorResult("OPENROUTER_API_KEY is not configured on the server.");
        const fixes = await getFixes(category);
        const fix = fixes.find((f) => f.title.toLowerCase() === title.toLowerCase());
        if (!fix) return errorResult(`No fix found titled "${title}"`);
        const categoryRow = await getCategory(category);
        const feedback = typeof args.feedback === "string" ? args.feedback : "";
        const draft = await draftFixContent(category, categoryRow?.brand ?? category, fix, feedback);
        const { setFixExecutionRoute, setFixChangeState } = await import("@/lib/supabase");
        await setFixExecutionRoute(category, title, "agent");
        await setFixChangeState(category, title, "draft_returned");
        return textResult(draft);
      }

      case "update_fix_status": {
        const title = typeof args.fixTitle === "string" ? args.fixTitle.trim() : "";
        const status = typeof args.status === "string" ? args.status : "";
        const note = typeof args.note === "string" ? args.note.trim() : "";
        const changeState = typeof args.changeState === "string" ? args.changeState : "";
        if (!title || !(VALID_STATUSES as readonly string[]).includes(status)) {
          return errorResult("fixTitle and a valid status are required");
        }
        if ((status === "in_progress" || status === "done") && note.length < MIN_NOTE_LENGTH) {
          return errorResult(`A real note (at least ${MIN_NOTE_LENGTH} characters) is required to move a fix to in_progress or done`);
        }
        const { setFixStatus, setFixExecutionRoute, setFixChangeState } = await import("@/lib/supabase");
        await setFixStatus(category, title, status as FixRow["status"], note || undefined, { type: "assistant", label: "MCP assistant token" });
        if (changeState === "draft_returned" || changeState === "implemented") {
          // A connected assistant updating this directly (rather than via the
          // dashboard or the auto-draft agent) is, by definition, the
          // customer's own-LLM route.
          await setFixExecutionRoute(category, title, "own_llm");
          await setFixChangeState(category, title, changeState);
        }
        const { auditInternalAction } = await import("@/lib/actionService");
        await auditInternalAction({
          category,
          fixTitle: title,
          actionType: "mcp_update_fix_status",
          eventType: "internal_status_mutation",
          actor: { id: requesterId, role: "assistant", category, label: "MCP assistant token" },
          details: { status, change_state: changeState || null, note_length: note.length },
        });
        return textResult(`Updated "${title}" to ${status}${changeState ? ` (${changeState})` : ""}.`);
      }

      case "request_outbound_action": {
        const actionType = typeof args.actionType === "string" ? args.actionType : "";
        const payload = args.payload && typeof args.payload === "object" && !Array.isArray(args.payload)
          ? args.payload as Record<string, unknown>
          : null;
        const fixTitle = typeof args.fixTitle === "string" ? args.fixTitle.trim() : null;
        if (!actionType || !payload) return errorResult("actionType and an object payload are required");
        const { requestAction } = await import("@/lib/actionService");
        const request = await requestAction({
          category,
          fixTitle,
          actionType,
          payload,
          forceApproval: true,
          actor: { id: requesterId, role: "assistant", category, label: "MCP assistant token" },
        });
        return textResult(JSON.stringify({
          action_id: request.request.id,
          state: request.request.state,
          pending_approval: request.pending,
          message: request.pending ? "A human approver must approve this request before it executes." : "The action request was recorded.",
        }));
      }

      default:
        return errorResult(`Unknown tool "${name}"`);
    }
  } catch (err) {
    return errorResult(err instanceof Error ? err.message : String(err));
  }
}
