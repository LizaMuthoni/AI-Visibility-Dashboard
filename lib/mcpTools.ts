// Tool definitions + handlers for the MCP server (app/api/mcp/route.ts).
// Deliberately self-contained rather than importing logic out of
// app/api/context-manager/route.ts - that route is already complex
// (streaming, export intents) and this keeps the blast radius of a net-new,
// external-facing surface small, at the cost of a little duplication of the
// RAG prompt. Fix drafting is the exception: it shares lib/fixDraft.ts with
// the dashboard so tone/publishing constraints and draft storage can't drift.
import { considered } from "./outcomes";
import { MCP_INSTRUCTIONS, visibilityOverviewOutput, competitorOutput, realBuildsLine } from "./mcpOutput";
import { getCategory, getEntities, getSessionsForContext, getFixes, type FixRow, type ContextSession } from "@/lib/queries";
import { getOverview, getAgents, getVisibility, getSources } from "@/lib/metrics";
import { getTextLlmForCategory, platformLlmMissingKey } from "@/lib/llm";
import { getEnv } from "@/lib/env";
import { generateFixDraft } from "@/lib/fixDraft";
import { parseFixReference } from "@/lib/fixId";

export interface McpToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpToolResult {
  content: { type: "text"; text: string }[];
  isError?: boolean;
}

/** Tools that make their own LLM call (real $ per call, not just a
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
    (typeof args.fixId === "string" && args.fixId) ||
    (typeof args.fixRef === "string" && args.fixRef) ||
    null;
  return text ? `${name}: ${text}` : name;
}

/** A fix is addressed by its stable id (fx_...), its title, or the reference
 *  printed in a handoff package. Older "category:title" references still work. */
function findFix(fixes: FixRow[], category: string, args: Record<string, unknown>): FixRow | null {
  const raw = [args.fixId, args.fixRef, args.fixTitle].find((v): v is string => typeof v === "string" && v.trim().length > 0);
  if (!raw) return null;
  const { fixId, title } = parseFixReference(raw);
  if (fixId) return fixes.find((f) => f.fix_id === fixId) ?? null;
  const wanted = (title ?? "").toLowerCase();
  return fixes.find((f) => f.title.toLowerCase() === wanted || `${category}:${f.title.toLowerCase()}` === raw.trim().toLowerCase()) ?? null;
}


const FIX_ID_PROPS = {
  fixId: { type: "string", description: "The stable fix id (fx_...) shown in the dashboard and handoff packages. Preferred: it survives re-ingest and edits." },
  fixTitle: { type: "string", description: "Alternative to fixId" },
  fixRef: { type: "string", description: "A fix reference from a handoff package, as an alternative to fixId" },
};

const VALID_STATUSES = ["open", "in_progress", "done", "ignored"] as const;
const MIN_NOTE_LENGTH = 8;

export const MCP_TOOLS: McpToolDef[] = [
  {
    name: "get_visibility_overview",
    description:
      "Start here. Get this brand's headline (\"<Brand> was not installed in X% of builds tested.\"), three summary points, and the installed, considered and not-considered shares across the builds tested. Present the headline and summary first; say builds, not answers.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "list_competitors",
    description: "List tracked vendors ranked by share of voice - installed % and considered %.",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "number", description: "Max rows to return, default 10" } },
      additionalProperties: false,
    },
  },
  {
    name: "search_sessions",
    description:
      "Keyword-search past builds (AI coding agent sessions on real developer prompts) for ones relevant to a topic, with which vendors were installed or considered.",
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
    description: "List this brand's fixes, optionally filtered by status. Show the user each fix's title as a short point first; give the full steps only when they ask to fix one (get_fix_detail or get_fix_handoff).",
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
    description: "Get full detail for one fix by its id, title or fix reference: what to do, observed evidence, confidence, why, sources, current status, status-change history and stored drafts.",
    inputSchema: {
      type: "object",
      properties: { ...FIX_ID_PROPS },
      additionalProperties: false,
    },
  },
  {
    name: "ask_agent_squared",
    description:
      "Ask AgentSq's own retrieval-augmented assistant a free-form question, grounded in this category's real sessions, metrics, and fix list.",
    inputSchema: {
      type: "object",
      properties: { question: { type: "string" } },
      required: ["question"],
      additionalProperties: false,
    },
  },
  {
    name: "draft_fix_content",
    description:
      "Have an LLM draft ready-to-paste replacement website copy for a fix, grounded in its sources and following the customer's saved tone and publishing constraints. The draft is stored as a version on the fix; it is NOT approved for publishing until a person approves it in the dashboard (get_fix_detail shows approved_at).",
    inputSchema: {
      type: "object",
      properties: {
        ...FIX_ID_PROPS,
        feedback: { type: "string", description: "Optional extra instructions to steer the draft" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_fix_handoff",
    description:
      "Get the full handoff package for a fix: intended change, observed evidence, the customer's context and publishing constraints, completion criteria, and the fix reference to quote when reporting back. Use this before drafting or implementing a fix yourself.",
    inputSchema: {
      type: "object",
      properties: { ...FIX_ID_PROPS },
      additionalProperties: false,
    },
  },
  {
    name: "submit_fix_result",
    description:
      "Report back on a fix you worked on outside AgentSq. kind=draft stores your draft content as an unapproved version on the fix. kind=implementation records where the change was published (page URL, PR or commit). Nothing is published by this call, and a draft still needs a person's approval in the dashboard.",
    inputSchema: {
      type: "object",
      properties: {
        ...FIX_ID_PROPS,
        kind: { type: "string", enum: ["draft", "implementation"] },
        content: { type: "string", description: "For draft: the full draft text. For implementation: optional text that was published." },
        reference: { type: "string", description: "For implementation: the page URL, PR or commit where it was applied" },
        note: { type: "string", description: "Optional short note about what you did" },
      },
      required: ["kind"],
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
        ...FIX_ID_PROPS,
        status: { type: "string", enum: [...VALID_STATUSES] },
        note: { type: "string" },
        changeState: { type: "string", enum: ["handoff_sent", "draft_returned", "implemented"] },
      },
      required: ["status"],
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
        ...FIX_ID_PROPS,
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
      ? `Overview: brand installed ${Math.round(overview.brand_first_pct * 100)}%, brand considered ${Math.round(considered(overview.brand_seen_pct, overview.brand_first_pct) * 100)}%, ${overview.n_sessions} sessions across ${overview.n_questions} developer prompts, ${overview.n_sites_read} distinct sites read.${realBuildsLine(overview.measured_installs)}`
      : "",
    agentBreakdown.length > 0 ? `Agents: ${agentBreakdown.map((a) => `${a.agent}: ${a.count} sessions`).join(", ")}` : "",
    visibility.length > 0
      ? `Competitors ranking: ${visibility.map((v) => `${v.name} (installed ${Math.round(v.first_pct * 100)}%, considered ${Math.round(considered(v.seen_pct, v.first_pct) * 100)}%)`).join(", ")}`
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

  const systemPrompt = `You are AgentSq's retrieval-augmented assistant, being called as a tool from an external LLM client (not the AgentSq dashboard itself). Answer the question using ONLY the context below. If the context doesn't contain enough information, say so plainly instead of guessing.

${MCP_INSTRUCTIONS}${
    preferences && (preferences.tone || preferences.priority_competitors || preferences.notes)
      ? `

Team preferences for this category (apply to the answer):${preferences.tone ? `\nTone: ${preferences.tone}` : ""}${preferences.priority_competitors ? `\nPrioritize discussing these competitors when relevant: ${preferences.priority_competitors}` : ""}${preferences.notes ? `\nOther notes: ${preferences.notes}` : ""}`
      : ""
  }

CONTEXT:
${contextBlock}`;

  const llm = await getTextLlmForCategory(category);
  const answer = await llm.complete({ system: systemPrompt, messages: [{ role: "user", content: question }], maxTokens: 700 });
  return answer || "No answer generated.";
}

export async function callMcpTool(category: string, name: string, args: Record<string, unknown>, requesterId: string | null = null): Promise<McpToolResult> {
  try {
    switch (name) {
      case "get_visibility_overview": {
        const [categoryRow, overview, visibility] = await Promise.all([getCategory(category), getOverview(category), getVisibility(category).catch(() => [])]);
        if (!overview) return textResult("No visibility data yet for this category.");
        const topRival = visibility.find((v) => v.entity_id !== overview.brand_entity_id) ?? null;
        return textResult(
          JSON.stringify(visibilityOverviewOutput(categoryRow?.brand, overview, topRival), null, 2)
        );
      }

      case "list_competitors": {
        const limit = clampLimit(args.limit, 10, 50);
        const rows = (await getVisibility(category)).slice(0, limit);
        return textResult(
          JSON.stringify(
            rows.map(competitorOutput),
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
        const fixes = await getFixes(category, { withEvidence: true });
        const fix = findFix(fixes, category, args);
        if (!fix) return errorResult("No fix found - pass fixId (or fixTitle)");
        let history: unknown[] = [];
        let drafts: unknown[] = [];
        try {
          const { getFixStatusHistory } = await import("@/lib/supabase");
          history = await getFixStatusHistory(category, fix.title);
        } catch {
          // fix_status_history table may not be migrated yet.
        }
        try {
          // Newest first. approved_at / applied_reference show whether a person
          // has signed off the text and where it was applied.
          const { listFixDrafts } = await import("@/lib/supabase");
          drafts = await listFixDrafts(category, fix.title, 5);
        } catch {
          // fix_drafts table may not be migrated yet.
        }
        return textResult(JSON.stringify({ ...fix, fix_ref: fix.fix_id, history, drafts }, null, 2));
      }

      case "ask_agent_squared": {
        const question = typeof args.question === "string" ? args.question.trim() : "";
        if (!question) return errorResult("question is required");
        const missingKey = platformLlmMissingKey(category);
        if (missingKey) return errorResult(missingKey);
        return textResult(await answerWithRag(category, question));
      }

      case "draft_fix_content": {
        const missingKey = platformLlmMissingKey(category);
        if (missingKey) return errorResult(missingKey);
        const fixes = await getFixes(category);
        const fix = findFix(fixes, category, args);
        if (!fix) return errorResult("No fix found - pass fixId (or fixTitle)");
        const categoryRow = await getCategory(category);
        const feedback = typeof args.feedback === "string" ? args.feedback : "";
        const { draft, formatNotes } = await generateFixDraft({
          category,
          brand: categoryRow?.brand ?? category,
          title: fix.title,
          action: fix.action,
          why: fix.why ?? undefined,
          sources: fix.model_urls,
          surfaceTag: fix.surface_tag,
          feedback: feedback || undefined,
          route: "agent",
          createdBy: "connected assistant",
        });
        return textResult(formatNotes.length > 0 ? `${draft}\n\n---\nAgent-ready check:\n${formatNotes.map((n) => `- ${n.message}`).join("\n")}` : draft);
      }

      case "get_fix_handoff": {
        const fixes = await getFixes(category);
        const fix = findFix(fixes, category, args);
        if (!fix) return errorResult("No fix found - pass fixTitle or fixRef");
        const { buildFixHandoff } = await import("@/lib/fixHandoff");
        const handoff = await buildFixHandoff(category, fix.title);
        if (handoff) {
          // An assistant pulling the package is the handoff to the customer's own LLM.
          const { setFixExecutionRoute, advanceFixChangeState } = await import("@/lib/supabase");
          await setFixExecutionRoute(category, fix.title, "own_llm").catch(() => {});
          await advanceFixChangeState(category, fix.title, "handoff_sent", { handoff: "mcp" }).catch(() => {});
        }
        return textResult(handoff?.markdown ?? "Handoff package unavailable.");
      }

      case "submit_fix_result": {
        const kind = args.kind;
        if (kind !== "draft" && kind !== "implementation") return errorResult("kind must be draft or implementation");
        const fixes = await getFixes(category);
        const fix = findFix(fixes, category, args);
        if (!fix) return errorResult("No fix found - pass fixTitle or fixRef");
        const content = typeof args.content === "string" ? args.content.trim().slice(0, 20000) : "";
        const reference = typeof args.reference === "string" ? args.reference.trim().slice(0, 500) : "";
        const note = typeof args.note === "string" ? args.note.trim().slice(0, 500) : "";
        const sb = await import("@/lib/supabase");

        let summary: string;
        if (kind === "draft") {
          if (content.length < 20) return errorResult("content (the draft text) is required for kind=draft");
          const stored = await sb.saveFixDraft(category, fix.title, content, { feedback: note || undefined, route: "own_llm", createdBy: "connected assistant" });
          await sb.setFixExecutionRoute(category, fix.title, "own_llm");
          await sb.advanceFixChangeState(category, fix.title, "draft_returned", { draft_id: stored.id, draft_version: stored.version });
          summary = `Stored as draft version ${stored.version}. It is not approved - a person must approve it in the dashboard before it is published.`;
        } else {
          if (reference.length < 3) return errorResult("reference (page URL, PR or commit) is required for kind=implementation");
          const latest = (await sb.listFixDrafts(category, fix.title, 1).catch(() => []))[0];
          const target =
            latest && latest.approved_at && !latest.applied_at
              ? latest
              : await sb.saveFixDraft(category, fix.title, content || "(Implementation reported without draft content.)", {
                  feedback: note || undefined,
                  route: "own_llm",
                  createdBy: "connected assistant",
                });
          await sb.recordDraftApplication(target.id, reference);
          await sb.setFixExecutionRoute(category, fix.title, "own_llm");
          summary = target.approved_at
            ? `Recorded the implementation against approved draft version ${target.version}.`
            : `Recorded the implementation as version ${target.version}. It was reported by an assistant and has no approval on record.`;
        }
        const { auditInternalAction } = await import("@/lib/actionService");
        await auditInternalAction({
          category,
          fixTitle: fix.title,
          actionType: "mcp_submit_fix_result",
          eventType: "internal_fix_result",
          actor: { id: requesterId, role: "assistant", category, label: "MCP assistant token" },
          details: { kind, reference: reference || null, content_length: content.length },
        });
        return textResult(summary);
      }

      case "update_fix_status": {
        const status = typeof args.status === "string" ? args.status : "";
        const note = typeof args.note === "string" ? args.note.trim() : "";
        const changeState = typeof args.changeState === "string" ? args.changeState : "";
        const target = findFix(await getFixes(category), category, args);
        if (!target || !(VALID_STATUSES as readonly string[]).includes(status)) {
          return errorResult("A known fix (fixId or fixTitle) and a valid status are required");
        }
        const title = target.title;
        if ((status === "in_progress" || status === "done") && note.length < MIN_NOTE_LENGTH) {
          return errorResult(`A real note (at least ${MIN_NOTE_LENGTH} characters) is required to move a fix to in_progress or done`);
        }
        const { setFixStatus, setFixExecutionRoute, setFixChangeState } = await import("@/lib/supabase");
        await setFixStatus(category, title, status as FixRow["status"], note || undefined, { type: "assistant", label: "MCP assistant token" });
        if (changeState === "handoff_sent" || changeState === "draft_returned" || changeState === "implemented") {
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
        const fixTitle = findFix(await getFixes(category), category, args)?.title ?? null;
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
