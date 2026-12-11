// Rough cost of the things AgentSq does that call a paid service. The database does not
// record what each call cost, so these are planning estimates in US dollars, not invoices.
// Change a number here and the admin spend view and the "this will cost about..." notes
// in the app both follow. Check them against the OpenRouter bill (which now includes the
// model runs' web searches) now and then.

/** One study session = one agent working through one prompt, including its web searches. */
export const SESSION_COST_USD: Record<"coding-agent" | "model", number> = {
  "coding-agent": 0.35,
  model: 0.08,
};

/** Actions that cost something to run. Anything not listed is treated as free. */
export const ACTION_COST_USD: Record<string, number> = {
  refresh_dispatch: 0.0, // starts a GitHub workflow; the study cost is counted per session
  local_refresh: 0.0,
  help_email: 0.0,
  github_issue: 0.0,
  slack_message: 0.0,
  google_sheets_export: 0.0,
  airtable_export: 0.0,
  fix_draft: 0.12, // one LLM draft in the brand's tone
  draft_fix: 0.12,
  fix_retest: 0.8, // re-runs the sessions behind one fix
};

/** Plain-words description of what an action does, shown next to the cost. */
export const ACTION_COST_NOTE: Record<string, string> = {
  fix_draft: "One AI draft of the fix copy.",
  draft_fix: "One AI draft of the fix copy.",
  fix_retest: "Re-runs the study sessions behind this fix.",
  refresh_dispatch: "A full refresh. Each study session in it is billed separately.",
};

export function estimateActionCostUsd(actionType: string): number {
  return ACTION_COST_USD[actionType] ?? 0;
}

export function estimateSessionCostUsd(tier: "coding-agent" | "model", sessions: number): number {
  return SESSION_COST_USD[tier] * sessions;
}

/** "$0.35", "$12.40", "under $0.01" — never a bare 0 for something that is not free. */
export function formatUsd(value: number): string {
  if (value <= 0) return "$0";
  if (value < 0.01) return "under $0.01";
  return `$${value.toFixed(2)}`;
}

/** The sentence shown before an AI action runs, or null when the action is free. */
export function costNotice(actionType: string, count = 1): string | null {
  const unit = estimateActionCostUsd(actionType);
  if (unit <= 0) return null;
  const total = unit * count;
  const note = ACTION_COST_NOTE[actionType];
  return `Estimated cost: about ${formatUsd(total)}${count > 1 ? ` for ${count}` : ""}. ${note ?? ""}`.trim();
}
