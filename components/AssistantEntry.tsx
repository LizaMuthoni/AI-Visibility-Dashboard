"use client";

import { useState } from "react";
import { Check, Copy, Plug } from "lucide-react";
import { useConnectionState } from "./useConnectionState";

interface AssistantEntryProps {
  category: string;
  /** Where setup should send the user back to (same-origin path). */
  returnPath: string;
  /** Fix scope, when opened from a fix. Otherwise the prompt is scoped to the view. */
  fix?: { fixId: string; title: string };
  /** What the user is looking at, e.g. "the competitor ranking". */
  topic?: string;
}

function buildPrompt(category: string, fix: AssistantEntryProps["fix"], topic: string | undefined): string {
  if (fix) {
    return [
      `Use the Agent Squared tools for the "${category}" category.`,
      `1. Call get_fix_handoff with fixId "${fix.fixId}" (${fix.title}) to get the evidence and completion criteria.`,
      `2. Propose the change and return it with submit_fix_result (fixId "${fix.fixId}").`,
      `3. Report progress with update_fix_status (fixId "${fix.fixId}") and include the URL, PR or commit once the change is live.`,
    ].join("\n");
  }
  return [
    `Use the Agent Squared tools for the "${category}" category.`,
    `I am looking at ${topic ?? "this view"}. Start with get_visibility_overview and list_fixes, explain what stands out, and tell me which fix to work on first.`,
    `When I pick one, call get_fix_handoff with its fixId.`,
  ].join("\n");
}

/** Entry point to the connected assistant from a fix or an analysis view. The
 *  assistant sees the same category as the dashboard (its token is scoped to one
 *  category). If it is not connected, this opens setup and comes back here. */
export default function AssistantEntry({ category, returnPath, fix, topic }: AssistantEntryProps) {
  const conn = useConnectionState(category);
  const [copied, setCopied] = useState(false);
  const ready = conn.assistant.state !== "none";

  async function copy() {
    try {
      await navigator.clipboard.writeText(buildPrompt(category, fix, topic));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard unavailable
    }
  }

  const setupHref =
    `/agentsq-plugin?category=${encodeURIComponent(category)}&returnTo=${encodeURIComponent(returnPath)}` +
    (fix ? `&fixTitle=${encodeURIComponent(fix.title)}&fixId=${encodeURIComponent(fix.fixId)}` : "");

  if (!conn.loaded) return null;

  return ready ? (
    <button
      type="button"
      onClick={copy}
      className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-[11px] font-medium text-muted transition hover:border-accent hover:text-ink"
      title="Copies a prompt for your connected assistant, scoped to this category"
    >
      {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
      {copied ? "Copied - paste into your assistant" : fix ? "Work on this fix in your assistant" : "Ask your assistant about this"}
    </button>
  ) : (
    <a
      href={setupHref}
      className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-[11px] font-medium text-muted transition hover:border-accent hover:text-ink"
    >
      <Plug className="h-3 w-3" /> Connect your assistant
    </a>
  );
}
