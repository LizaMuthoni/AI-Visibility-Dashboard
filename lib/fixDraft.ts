// Shared "draft the content for a fix" path used by both the dashboard
// (app/api/fixes/draft) and the MCP draft_fix_content tool, so the customer's
// tone and publishing constraints are applied - and the draft is stored for
// review - no matter which surface asked for it.
import { getTextLlmForCategory } from "@/lib/llm";
import { getEnv } from "@/lib/env";
import type { FixDraft } from "@/lib/supabase";

export interface DraftFixInput {
  category: string;
  brand: string;
  title: string;
  action: string;
  why?: string;
  sources?: { url: string; note?: string }[];
  /** Present for a revise pass: edit this draft per `feedback` instead of starting over. */
  previousDraft?: string;
  feedback?: string;
  route: "agent" | "own_llm";
  createdBy?: string;
  /** Tell the client the draft is back (IMP-08): true when the team made it, not the client. */
  notifyClient?: boolean;
}

export interface DraftFixResult {
  draft: string;
  /** The stored version, or null when storage isn't available (migration not
   *  applied / DB unreachable) - drafting itself still succeeded. */
  stored: FixDraft | null;
  /** Which saved customer settings shaped the draft, e.g. "tone". */
  contextApplied: string[];
}

interface CustomerContext {
  block: string;
  applied: string[];
}

/** The customer's saved tone / competitor priorities / notes / publishing
 *  constraints as a prompt block, or an empty block if none are configured
 *  (or the database isn't reachable). */
async function loadCustomerContext(category: string): Promise<CustomerContext> {
  if (!getEnv("SUPABASE_URL") || !getEnv("SUPABASE_SERVICE_ROLE_KEY")) return { block: "", applied: [] };
  try {
    const { getCategoryPreferences } = await import("@/lib/supabase");
    const prefs = await getCategoryPreferences(category);
    if (!prefs) return { block: "", applied: [] };
    const lines: string[] = [];
    const applied: string[] = [];
    if (prefs.tone) {
      lines.push(`- Tone: ${prefs.tone}`);
      applied.push("tone");
    }
    if (prefs.priority_competitors) {
      lines.push(`- Competitors to prioritize in comparisons: ${prefs.priority_competitors}`);
      applied.push("priority competitors");
    }
    if (prefs.notes) {
      lines.push(`- Other notes: ${prefs.notes}`);
      applied.push("notes");
    }
    if (prefs.publishing_constraints) {
      lines.push(`- Publishing constraints (hard rules - never violate these): ${prefs.publishing_constraints}`);
      applied.push("publishing constraints");
    }
    if (lines.length === 0) return { block: "", applied: [] };
    return { block: `Customer context and constraints (follow these):\n${lines.join("\n")}`, applied };
  } catch {
    return { block: "", applied: [] };
  }
}

function buildPrompt(input: DraftFixInput, contextBlock: string): string {
  const { brand, title, action, why, sources, previousDraft, feedback } = input;
  const sourceList = (sources ?? [])
    .slice(0, 4)
    .map((s) => `- ${s.url}${s.note ? ` — ${s.note}` : ""}`)
    .join("\n");

  // A "revise" pass (part of the draft -> review -> revise loop) edits the
  // previous draft per the given feedback instead of starting from scratch,
  // so earlier good parts aren't lost on a small requested change.
  if (previousDraft) {
    return `You are a content/growth engineer revising draft copy for a fix on ${brand}'s website.

Fix: ${title}
What to do: ${action}
${why ? `Why it matters: ${why}` : ""}
${contextBlock}

Previous draft:
${previousDraft}

Requested changes: ${feedback || "Tighten it up and make it more concrete."}

Write the full revised, ready-to-paste content incorporating the requested changes - not just a diff or description of what changed.`;
  }

  return `You are a content/growth engineer drafting the actual replacement copy for a fix on ${brand}'s website.

Fix: ${title}
What to do: ${action}
${why ? `Why it matters: ${why}` : ""}
${sourceList ? `Sources to reference:\n${sourceList}` : ""}
${feedback ? `Additional instructions: ${feedback}` : ""}
${contextBlock}

Write the ready-to-paste content: a short headline, 2-4 sentences of body copy implementing the change, and (if relevant) a brief comparison table in markdown naming the specific competitors mentioned above. Be concrete and specific to this fix, not generic advice.`;
}

/** Generates the draft, then (best effort) stores it as the next version and
 *  records the route / draft_returned state. Only the LLM call is allowed to
 *  fail the request - storage problems never lose a draft the user is
 *  about to read. */
export async function generateFixDraft(input: DraftFixInput): Promise<DraftFixResult> {
  const context = await loadCustomerContext(input.category);
  const prompt = buildPrompt(input, context.block);

  const llm = await getTextLlmForCategory(input.category);
  const draft = await llm.complete({ messages: [{ role: "user", content: prompt }], maxTokens: 700 });

  let stored: FixDraft | null = null;
  if (draft && getEnv("SUPABASE_URL") && getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
    const { saveFixDraft, setFixExecutionRoute, advanceFixChangeState } = await import("@/lib/supabase");
    try {
      stored = await saveFixDraft(input.category, input.title, draft, {
        feedback: input.feedback,
        route: input.route,
        createdBy: input.createdBy,
      });
    } catch {
      // fix_drafts not migrated yet, or DB unreachable - the draft is still returned.
    }
    // A revision never moves the fix backwards; it only updates what the
    // attempt produced. Separate from storage so the state still advances
    // when fix_drafts isn't available.
    try {
      await setFixExecutionRoute(input.category, input.title, input.route);
      await advanceFixChangeState(input.category, input.title, "draft_returned", stored ? { draft_id: stored.id, draft_version: stored.version } : undefined);
    } catch {
      // Non-fatal.
    }
  }

  if (stored && input.notifyClient) {
    const { notifyFixEvent } = await import("@/lib/fixNotify");
    await notifyFixEvent({
      category: input.category,
      fixTitle: input.title,
      kind: "draft_returned",
      eventKey: `draft:${stored.id}`,
      summary: `Draft version ${stored.version} from ${input.route === "agent" ? "the AgentSq optimization agent" : "the AgentSq team"} is ready to review.`,
    });
  }

  return { draft, stored, contextApplied: context.applied };
}
