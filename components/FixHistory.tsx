"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import type { ActorKind, HistoryEntry } from "@/lib/fixHistory";

const KIND_STYLES: Record<ActorKind, string> = {
  client: "bg-accent-soft text-accent",
  team: "bg-positive-soft text-positive-ink",
  assistant: "bg-neutral-soft text-muted",
  agent: "bg-neutral-soft text-muted",
  system: "bg-neutral-soft text-muted",
};

const SHOWN_AT_FIRST = 8;

/** IMP-10: everything that happened to this fix, newest first - who, what and when. */
export default function FixHistory({ category, fixTitle, version = 0 }: { category: string; fixTitle: string; /** Change to reload. */ version?: number }) {
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let live = true;
    setError(null);
    fetch(`/api/fixes/history?category=${encodeURIComponent(category)}&fixTitle=${encodeURIComponent(fixTitle)}`)
      .then((res) => res.json())
      .then((json) => {
        if (!live) return;
        if (json?.ok) setHistory(json.history as HistoryEntry[]);
        else setError(json?.error || "Couldn't load the history.");
      })
      .catch(() => live && setError("Couldn't load the history."));
    return () => {
      live = false;
    };
  }, [category, fixTitle, version]);

  const shown = history && !showAll ? history.slice(0, SHOWN_AT_FIRST) : history;

  return (
    <div className="rounded-md border border-border bg-bg p-2.5">
      <div className="text-xs font-medium uppercase tracking-wide text-muted">History</div>
      <p className="mt-1 text-[11px] text-muted">Everything that happened to this fix: who did it, what changed and when, newest first.</p>
      {error ? (
        <p className="mt-1.5 text-[11px] text-warning">{error}</p>
      ) : !history ? (
        <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted">
          <Loader2 className="h-3 w-3 animate-spin" /> Loading…
        </p>
      ) : history.length === 0 ? (
        <p className="mt-1.5 text-[11px] text-muted">Nothing has happened to this fix yet.</p>
      ) : (
        <>
          <ol className="mt-2 space-y-1.5">
            {shown!.map((e, i) => (
              <li key={`${e.at}-${i}`} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 text-[11px]">
                <time dateTime={e.at} className="whitespace-nowrap tabular-nums text-muted" title={new Date(e.at).toLocaleString()}>
                  {new Date(e.at).toLocaleDateString([], { day: "numeric", month: "short" })}
                </time>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-1.5">
                    <span className="font-medium text-ink">{e.what}</span>
                    <span className={`max-w-full truncate rounded-full px-1.5 py-px text-[10px] font-medium ${KIND_STYLES[e.who.kind]}`}>{e.who.label}</span>
                  </div>
                  {e.detail && <p className="break-words text-muted">{e.detail}</p>}
                  {e.link && (
                    <a href={e.link} target="_blank" rel="noreferrer noopener" className="inline-flex max-w-full items-center gap-1 text-accent hover:underline">
                      <span className="truncate">{e.link.replace(/^https?:\/\//, "")}</span>
                      <ExternalLink size={10} className="shrink-0" />
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ol>
          {history.length > SHOWN_AT_FIRST && (
            <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-1.5 text-[11px] font-medium text-accent hover:underline">
              {showAll ? "Show fewer" : `Show all ${history.length}`}
            </button>
          )}
        </>
      )}
    </div>
  );
}
