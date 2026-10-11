"use client";

import { useState } from "react";
import ContextManagerChat from "./ContextManagerChat";

const EXAMPLE_PROMPTS: { label: string; prompt: string }[] = [
  { label: "Overall visibility", prompt: "Summarize this category's overall visibility and the key headline stats." },
  { label: "Agent differences", prompt: "Which AI coding agents have sessions here, and how do their recommendations differ?" },
  { label: "Losing questions", prompt: "What buyer questions are being asked, and which one is the brand losing?" },
  { label: "Competitor gains", prompt: "Which competitors are gaining ground, and how do they compare to the brand?" },
  { label: "Top cited sources", prompt: "What sources/domains do agents cite most often when answering?" },
  { label: "Top fixes", prompt: "What are the top prioritized fixes to improve visibility here?" },
];

/** Compact, Clay-inspired RAG hero embedded at the top of the Overview page.
 *  Idle state is a single bold question + one input, with example prompts
 *  cycling through the placeholder and shown as suggestion chips. Reuses
 *  the same ContextManagerChat + /api/context-manager backend as the
 *  Context Manager page, grounded in every dashboard section for this
 *  category. */
export default function OverviewRagPanel({ category, brand }: { category: string; brand: string }) {
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);

  return (
    <div className="mx-auto max-w-3xl py-4">
      <h2 className="mb-4 text-center text-3xl font-semibold tracking-tight text-ink">What do you want to know?</h2>
      <div className="h-[320px]">
        <ContextManagerChat
          category={category}
          brand={brand}
          sessionId={null}
          prefillMessage={pendingPrompt}
          onPrefillConsumed={() => setPendingPrompt(null)}
          suggestionChips={EXAMPLE_PROMPTS}
          rotatingPlaceholders={EXAMPLE_PROMPTS.map((p) => p.prompt)}
        />
      </div>
    </div>
  );
}
