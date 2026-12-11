// Plain-text packages describing a fix: the own-LLM handoff (P-05) and the
// evidence / prior-attempts summary carried into activation tickets (P-06).
// One place so the fix is described the same way wherever it travels.
import { getCategory, getFixes, type FixRow } from "./queries";
import { PLACEMENT_LABELS } from "./fixPlacement";
import { draftKind, rulesFor } from "./agentReadyFormat";
import { getEnv } from "./env";

export function describeEvidence(fix: FixRow): string[] {
  const ev = fix.evidence;
  if (!ev || ev.sessions === 0) return ["No sessions are linked to this fix yet."];
  const lines = [
    `${ev.sessions} session(s) across ${ev.questions} developer prompt(s) and ${ev.agents.length} agent(s): ${ev.agents.join(", ")}.`,
    `The brand was installed in ${ev.brand_first}, considered in ${ev.brand_named_not_first}, and not considered in ${ev.brand_absent}.`,
  ];
  if (ev.top_winners.length > 0) lines.push(`Installed instead: ${ev.top_winners.map((w) => `${w.name} (${w.count})`).join(", ")}.`);
  if (ev.sources.length > 0) lines.push(`Cited pages and how many linked sessions read them: ${ev.sources.map((s) => `${s.url} (${s.sessions_read})`).join("; ")}.`);
  if (ev.study.first_session_at) {
    lines.push(
      `Study: sessions asked ${ev.study.first_session_at.slice(0, 10)}${ev.study.last_session_at && ev.study.last_session_at !== ev.study.first_session_at ? ` to ${ev.study.last_session_at.slice(0, 10)}` : ""}${ev.study.run_ids.length > 0 ? `; run(s) ${ev.study.run_ids.join(", ")}` : ""}.`
    );
  }
  if (fix.confidence) {
    lines.push(`Confidence ${fix.confidence.score}/100 (${fix.confidence.source}${fix.confidence.source === "manual" ? `; calculated ${fix.confidence.calculated}` : ""}).`);
  }
  return lines;
}

/** What has already been tried on this fix: status changes, drafts and earlier
 *  activation requests. Each source is optional - tables may not be migrated. */
export async function describePriorAttempts(category: string, fixTitle: string): Promise<string[]> {
  const lines: string[] = [];
  const sb = await import("./supabase");
  try {
    for (const h of (await sb.getFixStatusHistory(category, fixTitle)).slice(0, 6)) {
      lines.push(`${h.created_at.slice(0, 10)}: status ${h.status}${h.note ? ` - ${h.note}` : ""}`);
    }
  } catch {
    // history unavailable
  }
  try {
    for (const d of (await sb.listFixDrafts(category, fixTitle, 5)).reverse()) {
      const state = d.applied_at ? `applied (${d.applied_reference})` : d.approved_at ? `approved by ${d.approved_by}` : "not approved";
      lines.push(`${d.created_at.slice(0, 10)}: draft v${d.version} by ${d.created_by ?? "unknown"} via ${d.route ?? "unknown route"}, ${state}`);
    }
  } catch {
    // drafts unavailable
  }
  try {
    for (const r of await sb.listActivationRequests(category, fixTitle)) {
      lines.push(`${r.created_at.slice(0, 10)}: activation request ${r.status}${r.blockers ? `, blockers: ${r.blockers}` : ""}`);
    }
  } catch {
    // activation requests unavailable
  }
  return lines;
}

export interface FixHandoff {
  fixRef: string;
  title: string;
  markdown: string;
}

export async function buildFixHandoff(category: string, fixTitle: string): Promise<FixHandoff | null> {
  const fixes = await getFixes(category, { withEvidence: true });
  const fix = fixes.find((f) => f.title.toLowerCase() === fixTitle.trim().toLowerCase());
  if (!fix) return null;
  const fixRef = fix.fix_id;
  const brand = (await getCategory(category))?.brand ?? category;

  let prefs: Awaited<ReturnType<(typeof import("./supabase"))["getCategoryPreferences"]>> = null;
  if (getEnv("SUPABASE_URL") && getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
    try {
      prefs = await (await import("./supabase")).getCategoryPreferences(category);
    } catch {
      prefs = null;
    }
  }
  const context: string[] = [];
  if (prefs?.tone) context.push(`Tone: ${prefs.tone}`);
  if (prefs?.priority_competitors) context.push(`Competitors to prioritize: ${prefs.priority_competitors}`);
  if (prefs?.notes) context.push(`Notes: ${prefs.notes}`);
  if (prefs?.publishing_constraints) context.push(`Publishing constraints (hard rules): ${prefs.publishing_constraints}`);
  const approvalLine =
    prefs?.approval_mode === "agentsq_team"
      ? "Drafts need approval from the customer's team or the AgentSq team before publishing."
      : "Drafts need approval from the customer's own team before publishing.";

  const sources = fix.model_urls.map((u) => `- ${u.url}${u.note ? ` - ${u.note}` : ""}`);
  const offSite = fix.placement === "off_site";
  const linkedQuestions = fix.linked_question_ids.length;

  const markdown = [
    `# AgentSq fix handoff: ${fix.title}`,
    "",
    `Fix ID: \`${fixRef}\` (stable: it does not change when the fix is edited or a new study arrives)`,
    `Brand: ${brand}  |  Category: ${category}${fix.placement ? `  |  ${PLACEMENT_LABELS[fix.placement]}` : ""}`,
    "Quote the fix ID whenever you report back.",
    "",
    "## Intended change",
    offSite
      ? `Prepare content to publish or submit on third-party sites the brand doesn't control, so that: ${fix.action}`
      : fix.action,
    "",
    "## Observed evidence",
    ...describeEvidence(fix).map((l) => `- ${l}`),
    "",
    "## Why it matters (explanation)",
    fix.why ?? "Not recorded.",
    "",
    "## Expected benefit",
    fix.uplift_estimate ?? "Not recorded.",
    "",
    "## Sources to model",
    ...(sources.length > 0 ? sources : ["- None recorded."]),
    "",
    "## Write it so agents keep it",
    ...rulesFor(draftKind({ surfaceTag: fix.surface_tag, title: fix.title, action: fix.action })).map((r) => `- ${r.rule}`),
    "",
    "## Customer context and constraints",
    ...(context.length > 0 ? context.map((l) => `- ${l}`) : ["- None saved. Use a neutral, factual tone and make no claims you cannot source."]),
    `- ${approvalLine}`,
    "",
    "## Completion criteria",
    "- The change matches the intended change above and breaks none of the constraints.",
    "- A person has approved the final text before it is published.",
    "- You report where it was published (page URL, PR or commit) back against the fix reference.",
    `- AgentSq re-runs the study${linkedQuestions > 0 ? ` for the ${linkedQuestions} linked developer prompt(s)` : ""} and compares brand visibility with the baseline.`,
    "",
    "## Report back",
    `Use the AgentSq MCP tool \`submit_fix_result\` with fixId \`${fixRef}\`:`,
    "- kind: draft, with the content you produced; or",
    "- kind: implementation, with the page URL, PR or commit and a short note.",
    "If you are not connected to AgentSq, paste the draft into the fix's Draft tab or record the implementation there.",
  ].join("\n");

  return { fixRef, title: fix.title, markdown };
}
