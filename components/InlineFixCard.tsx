"use client";

import { useState } from "react";
import { Copy, Check, Loader2 } from "lucide-react";
import PutAgentOnItButton from "./PutAgentOnItButton";
import { useSignedIn } from "./SignedInContext";

export interface InlineFix {
  id: number;
  rank: number;
  title: string;
  action: string;
  why: string | null;
  model_urls: { url: string; note?: string }[];
}

function buildPrompt(fix: InlineFix, brand: string): string {
  const sources = fix.model_urls
    .slice(0, 4)
    .map((u) => `- ${u.url}${u.note ? ` — ${u.note}` : ""}`)
    .join("\n");
  return [
    `Update the relevant page(s) for ${brand} so that: ${fix.action}`,
    fix.why ? `Context: ${fix.why}` : "",
    sources ? `Reference these sources while rewriting:\n${sources}` : "",
    `Goal: improve how often AI coding agents recommend ${brand} when answering this buyer question.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Compact "issue + fix in the same place" card for dashboard sections -
 *  the client feedback asked for fixes to live inline instead of only on a
 *  separate Fix list page. Same "Put an agent on it" popup as the full Fix
 *  list detail panel, just collapsed into a smaller footprint. */
export default function InlineFixCard({
  fix,
  brand,
  category,
}: {
  fix: InlineFix;
  brand: string;
  category: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const signedIn = useSignedIn();
  const prompt = buildPrompt(fix, brand);

  async function handleRunPlatform() {
    if (drafting) return;
    setDrafting(true);
    setError(null);
    try {
      const res = await fetch("/api/fixes/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          brand,
          title: fix.title,
          action: fix.action,
          why: fix.why,
          sources: fix.model_urls,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) setError(json?.error || "Failed to generate a draft");
      else setDraft(json.draft);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDrafting(false);
    }
  }

  async function handleCopy() {
    if (!draft) return;
    try {
      await navigator.clipboard.writeText(draft);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // no-op
    }
  }

  return (
    <div className="rounded-lg border border-border bg-surface p-3">
      <div className="flex items-center gap-2">
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-[11px] font-semibold text-accent-ink">
          {fix.rank}
        </span>
        <span className="text-sm font-medium text-ink">{fix.title}</span>
      </div>
      <p className="mt-1.5 pl-7 text-xs text-muted">{fix.action}</p>
      <div className="mt-2 pl-7">
        {signedIn && (
          <PutAgentOnItButton category={category} localPrompt={prompt} onRunPlatform={handleRunPlatform} compact />
        )}
        {drafting && (
          <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted">
            <Loader2 className="h-3 w-3 animate-spin" /> Agent is working on it…
          </p>
        )}
        {error && <p className="mt-1.5 text-[11px] text-warning">{error}</p>}
        {draft && (
          <div className="mt-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-muted">Agent-drafted content</span>
              <button
                type="button"
                onClick={handleCopy}
                className="flex items-center gap-1 text-[11px] text-muted transition hover:text-accent"
              >
                {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <pre className="mt-1 whitespace-pre-wrap rounded-md border border-border bg-bg p-2.5 font-mono text-[11px] leading-relaxed text-ink">
              {draft}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
