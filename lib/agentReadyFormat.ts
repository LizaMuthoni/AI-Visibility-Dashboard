// Agent-ready writing rules for fix drafts and handoffs (JA-14), from Tom's
// Coding-Agent-SEO research compendium (2 Dec; J-29 write-up). A page reaches
// the agent's main model through several lossy steps: conversion to text
// (tables flatten, script-only content disappears), a length cut, and in
// Claude Code a small model that answers one focused question about the page
// and quotes at most 125 characters verbatim. So the answer goes first, each
// fact travels with its conditions, and failures get literal error blocks.
//
// Pure, so the draft prompt, the handoff package and the draft check agree.

export type DraftKind = "page" | "setup" | "off_site";

export interface AgentReadyRule {
  id: string;
  rule: string;
  /** Which drafts it applies to; all of them when absent. */
  kinds?: DraftKind[];
}

export const AGENT_READY_RULES: AgentReadyRule[] = [
  {
    id: "answer_first",
    rule: "Answer the developer's question in the first one or two sentences: what it does, the install command and when to choose it. Agents often see only a short answer about the page, not the page.",
  },
  {
    id: "fact_with_conditions",
    rule: "Keep each fact together with its conditions in one sentence: the default, its units, the supported version and any special values (e.g. \"timeoutMs defaults to 5000 in v3; 0 disables it; v2 uses seconds\").",
  },
  {
    id: "exact_identifiers",
    rule: "Use the exact package name, import path, API name and version, so an agent searching for those strings finds this page.",
  },
  {
    id: "facts_in_sentences",
    rule: "Don't leave a key fact only in a table: tables can flatten when agents convert the page. State the deciding facts in sentences; a table can repeat them.",
  },
  {
    id: "error_blocks",
    rule: "For each failure, add a short block: the literal error message, the fix, and the expected outcome once it works.",
    kinds: ["setup"],
  },
  {
    id: "runnable_example",
    rule: "Include a short runnable example that completes the task, for the current version.",
    kinds: ["setup"],
  },
  {
    id: "in_initial_html",
    rule: "Publish the content in the page's HTML, not in tabs or sections that only load with JavaScript, and link it from the same host (agents may not follow a redirect to another domain).",
    kinds: ["page", "setup"],
  },
  {
    id: "every_copy",
    rule: "Open with a literal one-line description and the canonical install command, and keep it consistent with the current docs. On a package README (npm, PyPI) or GitHub README, add a minimal example too: agents read those copies, and older copies stay in their memory.",
    kinds: ["off_site"],
  },
];

/** Picks the rule set for a fix: off-site placement, failing-setup fixes, or a page. */
export function draftKind(fix: { surfaceTag?: string | null; title: string; action: string }): DraftKind {
  if (fix.surfaceTag && ["your-listing", "publish-here", "request-mention"].includes(fix.surfaceTag)) return "off_site";
  if (/setup fails|fail to install|quick ?start|install(?:ation)? (?:error|fails)|\berrors?\b/i.test(`${fix.title} ${fix.action}`)) return "setup";
  return "page";
}

export function rulesFor(kind: DraftKind): AgentReadyRule[] {
  return AGENT_READY_RULES.filter((r) => !r.kinds || r.kinds.includes(kind));
}

/** The rules as a prompt block for the drafting model. */
export function agentReadyPromptBlock(kind: DraftKind): string {
  return `Write it so coding agents keep the facts when they read it:\n${rulesFor(kind)
    .map((r) => `- ${r.rule}`)
    .join("\n")}`;
}

export interface AgentReadyNote {
  id: string;
  message: string;
}

/** Longest first paragraph (after the headline) that still reads as "answer first". */
export const ANSWER_FIRST_CHARS = 320;

/** Quick checks on a returned draft, shown next to it. They flag what's easy
 *  to see in the text; they don't prove a draft is agent-ready. */
export function checkAgentReady(draft: string, kind: DraftKind): AgentReadyNote[] {
  const notes: AgentReadyNote[] = [];
  const blocks = draft
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);
  const isHeadline = (b: string) => /^#{1,6}\s/.test(b) || (!b.includes("\n") && b.length <= 90 && !/[.:]$/.test(b));
  const firstBody = blocks.find((b) => !isHeadline(b) && !b.startsWith("|") && !b.startsWith("```"));
  if (firstBody && firstBody.length > ANSWER_FIRST_CHARS) {
    notes.push({ id: "answer_first", message: `The first paragraph is ${firstBody.length} characters. Put the answer in one or two short sentences first.` });
  }
  const hasTable = /^\s*\|.+\|\s*$/m.test(draft) && /^\s*\|?\s*:?-{3,}/m.test(draft);
  if (hasTable) {
    notes.push({ id: "facts_in_sentences", message: "It has a table. Check the deciding facts are also stated in sentences, since tables can flatten when agents convert the page." });
  }
  if (kind === "setup") {
    if (!/```/.test(draft)) notes.push({ id: "runnable_example", message: "No code block. Add a short runnable example." });
    if (!/\berror\b/i.test(draft) || !/\b(fix|solution|resolve)\b/i.test(draft) || !/\b(expected|you should see|outcome|result)\b/i.test(draft)) {
      notes.push({ id: "error_blocks", message: "Add a block for each failure: the literal error, the fix and the expected outcome." });
    }
  }
  return notes;
}
