"use client";

import SearchRadar from "./SearchRadar";
import { useSignedIn } from "./SignedInContext";

const EXAMPLE_PROMPTS: { id: string; label: string; prompt: string }[] = [
  { id: "overall", label: "Overall visibility", prompt: "Summarize this category's overall visibility and the key headline stats." },
  { id: "agents", label: "Agent differences", prompt: "Which AI coding agents have sessions here, and how do their recommendations differ?" },
  { id: "losing", label: "Losing questions", prompt: "What buyer questions are being asked, and which one is the brand losing?" },
  { id: "gains", label: "Competitor gains", prompt: "Which competitors are gaining ground, and how do they compare to the brand?" },
  { id: "sources", label: "Top cited sources", prompt: "What sources/domains do agents cite most often when answering?" },
  { id: "fixes", label: "Top fixes", prompt: "What are the top prioritized fixes to improve visibility here?" },
];

/** Overview hero: "What do coding agents say about {brand}?" above the
 *  GEO Radar search radar - reuses the same /api/context-manager backend,
 *  grounded in every dashboard section for this category. */
export default function OverviewRagPanel({ category, brand }: { category: string; brand: string }) {
  const signedIn = useSignedIn();
  if (!signedIn) return null;
  return (
    <div className="mx-auto max-w-3xl py-4 text-center">
      <h2 className="text-3xl font-semibold tracking-tight text-label">What do coding agents say about {brand}?</h2>
      <p className="mt-1 text-sm text-muted">Ask a question, or pick one as the radar finds it.</p>
      <SearchRadar category={category} brand={brand} suggestions={EXAMPLE_PROMPTS} />
    </div>
  );
}
