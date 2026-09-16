"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";
import ContextManagerChat from "./ContextManagerChat";

const QUICK_TOPICS: { label: string; prompt: string }[] = [
  { label: "Overview", prompt: "Summarize this category's overall visibility and the key headline stats." },
  { label: "Agents", prompt: "Which AI coding agents have sessions here, and how do their recommendations differ?" },
  { label: "Prompts", prompt: "What buyer questions are being asked, and which one is the brand losing?" },
  { label: "Competitors", prompt: "Which competitors are gaining ground, and how do they compare to the brand?" },
  { label: "Sources", prompt: "What sources/domains do agents cite most often when answering?" },
  { label: "Pages", prompt: "Which specific pages get read most by agents researching an answer?" },
  { label: "Fix list", prompt: "What are the top prioritized fixes to improve visibility here?" },
  { label: "Sessions", prompt: "Give me a few examples of recent sessions and what they recommended." },
];

/** Large, always-visible RAG chatbox embedded at the top of the Overview
 *  page (replaces the old floating chat button). Reuses the same
 *  ContextManagerChat + /api/context-manager backend as the Context Manager
 *  page, grounded in every dashboard section for this category. */
export default function OverviewRagPanel({ category, brand }: { category: string; brand: string }) {
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);

  return (
    <div className="flex h-[540px] flex-col overflow-hidden rounded-lg border border-border bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-accent" />
          <p className="text-sm font-semibold text-ink">Ask about {brand}&apos;s visibility</p>
        </div>
        <div className="flex flex-wrap justify-end gap-1.5">
          {QUICK_TOPICS.map((t) => (
            <button
              key={t.label}
              type="button"
              onClick={() => setPendingPrompt(t.prompt)}
              className="rounded-full border border-border bg-bg px-2 py-1 text-[11px] text-muted transition hover:border-accent hover:text-accent"
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <ContextManagerChat
          category={category}
          brand={brand}
          sessionId={null}
          prefillMessage={pendingPrompt}
          onPrefillConsumed={() => setPendingPrompt(null)}
        />
      </div>
    </div>
  );
}
