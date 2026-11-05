"use client";

import { useState } from "react";
import { Copy, Check, ExternalLink } from "lucide-react";

const DESTINATIONS = [
  { id: "claude", label: "Claude", url: "https://claude.ai/new" },
  { id: "chatgpt", label: "ChatGPT", url: "https://chat.openai.com/" },
] as const;

/** Copies a prompt to the clipboard and opens Claude/ChatGPT in a new tab -
 *  neither tool has a stable "pre-fill the first message" URL param, so
 *  this is the most reliable one-click flow available. Used both as a
 *  compact per-row action (Open Elsewhere page) and, with `compact`
 *  omitted, as a standalone block with its own heading/instructions. */
export default function OpenElsewhereButtons({ prompt, compact }: { prompt: string; compact?: boolean }) {
  const [copiedFor, setCopiedFor] = useState<string | null>(null);

  async function handleOpen(destId: string, url: string) {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedFor(destId);
      setTimeout(() => setCopiedFor(null), 4000);
    } catch {
      // Clipboard can fail (permissions/insecure context) - still open the
      // tab so the person can copy the prompt from this page manually.
    }
    window.open(url, "_blank", "noreferrer");
  }

  const buttons = (
    <div className="flex flex-wrap gap-2">
      {DESTINATIONS.map((d) => (
        <button
          key={d.id}
          type="button"
          onClick={() => handleOpen(d.id, d.url)}
          className={`flex items-center gap-1.5 rounded-md border border-border bg-bg text-ink transition hover:border-accent hover:text-accent ${
            compact ? "px-2 py-1 text-[11px]" : "px-3 py-1.5 text-xs font-medium"
          }`}
        >
          {copiedFor === d.id ? (
            <Check className={compact ? "h-3 w-3 text-positive" : "h-3.5 w-3.5 text-positive"} />
          ) : (
            <Copy className={compact ? "h-3 w-3" : "h-3.5 w-3.5"} />
          )}
          {d.label}
          {!compact && <ExternalLink className="h-3 w-3 text-muted" />}
        </button>
      ))}
    </div>
  );

  if (compact) {
    return (
      <div>
        {buttons}
        {copiedFor && <p className="mt-1 text-[10px] text-positive-ink">Copied - paste it in the new tab.</p>}
      </div>
    );
  }

  return (
    <section className="mb-8 rounded-lg border border-border bg-surface p-4">
      <h2 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
        Try this prompt in your own LLM
      </h2>
      <ol className="mb-3 list-decimal space-y-0.5 pl-4 text-xs text-muted">
        <li>Click a button below - we copy the prompt and open the chat in a new tab.</li>
        <li>Paste (Ctrl/Cmd+V) into the message box.</li>
        <li>Send it and compare the answer to what happened here.</li>
      </ol>
      {buttons}
      {copiedFor && <p className="mt-1.5 text-[11px] text-positive-ink">Prompt copied - paste it in the new tab.</p>}
    </section>
  );
}
