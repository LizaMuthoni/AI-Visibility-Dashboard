"use client";

import { useState } from "react";
import { Sparkles, X } from "lucide-react";
import ContextManagerChat from "./ContextManagerChat";

const QUICK_TOPICS: { label: string; prompt: string }[] = [
  { label: "Overview", prompt: "Summarize this category's overall visibility and the key headline stats." },
  { label: "Agents", prompt: "Which AI coding agents have sessions here, and how do their recommendations differ?" },
  { label: "Prompts", prompt: "Which developer prompts are being run, and which one is the brand losing?" },
  { label: "Competitors", prompt: "Which competitors are gaining ground, and how do they compare to the brand?" },
  { label: "Sources", prompt: "What sources/domains do agents cite most often when answering?" },
  { label: "Pages", prompt: "Which specific pages get read most by agents researching an answer?" },
  { label: "Fix list", prompt: "What are the top prioritized fixes to improve visibility here?" },
  { label: "Sessions", prompt: "Give me a few examples of recent sessions and what they recommended." },
];

/** Floating chatbox on the Overview page, grounded in every dashboard
 *  section (Overview/Agents/Prompts/Competitors/Sources/Pages/Fix list/
 *  Sessions) via the same /api/context-manager backend. */
export default function OverviewChatWidget({ category, brand }: { category: string; brand: string }) {
  const [open, setOpen] = useState(false);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="fixed bottom-6 right-6 z-40 flex items-center gap-2 rounded-full bg-accent px-4 py-3 text-sm font-medium text-accent-ink shadow-lg transition hover:bg-accent/90"
        aria-label="Ask about this dashboard"
      >
        {open ? <X className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
        {open ? "Close" : "Ask about this dashboard"}
      </button>

      {open && (
        <div className="fixed bottom-24 right-6 z-40 flex h-[520px] w-[380px] max-w-[calc(100vw-3rem)] flex-col overflow-hidden rounded-lg border border-border bg-popover shadow-xl">
          <div className="border-b border-border px-4 py-2.5">
            <p className="text-sm font-semibold text-ink">Ask about {brand}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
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
      )}
    </>
  );
}
