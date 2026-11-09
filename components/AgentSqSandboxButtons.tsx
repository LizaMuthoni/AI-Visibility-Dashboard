"use client";

import { useState } from "react";
import { Copy, Check, ExternalLink, ChevronDown } from "lucide-react";

const PRIMARY_DESTINATIONS = [
  { id: "claude", label: "Claude", url: "https://claude.ai/new" },
  { id: "chatgpt", label: "ChatGPT", url: "https://chat.openai.com/" },
] as const;

const MORE_DESTINATIONS = [
  { id: "gemini", label: "Gemini", url: "https://gemini.google.com/app" },
  { id: "perplexity", label: "Perplexity", url: "https://www.perplexity.ai/" },
  { id: "grok", label: "Grok", url: "https://grok.com/" },
  { id: "deepseek", label: "DeepSeek", url: "https://chat.deepseek.com/" },
  { id: "mistral", label: "Mistral", url: "https://chat.mistral.ai/chat" },
] as const;

/** Copies a prompt to the clipboard and opens an LLM's chat in a new tab -
 *  none of these tools have a stable "pre-fill the first message" URL
 *  param, so this is the most reliable one-click flow available. Claude/
 *  ChatGPT are always visible; the rest sit behind a "More" toggle so the
 *  row doesn't default to a wall of buttons. Used both as a compact
 *  per-row action (AgentSq Sandbox page) and, with `compact` omitted, as a
 *  standalone block with its own heading/instructions. */
export default function AgentSqSandboxButtons({ prompt, compact }: { prompt: string; compact?: boolean }) {
  const [copiedFor, setCopiedFor] = useState<string | null>(null);
  const [showMore, setShowMore] = useState(false);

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

  function destButton(d: { id: string; label: string; url: string }) {
    return (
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
    );
  }

  const buttons = (
    <div className="flex flex-wrap items-center gap-2">
      {PRIMARY_DESTINATIONS.map(destButton)}
      {showMore && MORE_DESTINATIONS.map(destButton)}
      <button
        type="button"
        onClick={() => setShowMore((v) => !v)}
        className={`flex items-center gap-1 rounded-md border border-dashed border-border text-muted transition hover:border-accent hover:text-accent ${
          compact ? "px-2 py-1 text-[11px]" : "px-3 py-1.5 text-xs font-medium"
        }`}
      >
        <ChevronDown className={`h-3 w-3 transition-transform ${showMore ? "rotate-180" : ""}`} />
        {showMore ? "Fewer" : "More"}
      </button>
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
