// Labels for a fix's workflow, shared by the list, the panel and the metrics.
// Workflow stage (what has been done) is separate from the open / in progress /
// done status, and both are separate from the measured outcome (what a retest
// found): done never implies improved.
import type { FixRow } from "./queries";

export const CHANGE_STATE_LABELS: Record<FixRow["change_state"], string> = {
  none: "No work recorded",
  handoff_sent: "Handoff sent",
  draft_returned: "Draft returned",
  implemented: "Change implemented",
};

export const OUTCOME_LABELS: Record<FixRow["measured_outcome"], string> = {
  not_measured: "not measured",
  pending: "retest pending",
  improved: "improved",
  no_change: "no change",
  regressed: "regressed",
};

export const ROUTE_LABELS: Record<NonNullable<FixRow["execution_route"]>, string> = {
  agent: "Agent Squared optimization agent",
  own_llm: "Your own LLM / knowledge base",
  activation: "Agent Squared activation team",
};
