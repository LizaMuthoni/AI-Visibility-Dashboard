"use client";

import { useState } from "react";
import { Copy, Check, GitBranch, Loader2 } from "lucide-react";
import FixImpactChart, { type FixChartData } from "./FixImpactChart";
import PutAgentOnItButton from "./PutAgentOnItButton";
import RescueButton from "./RescueButton";
import type { FixRow } from "@/lib/queries";

const STATUS_OPTIONS: { value: FixRow["status"]; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "in_progress", label: "In progress" },
  { value: "done", label: "Done" },
  { value: "ignored", label: "Ignored" },
];

/** Deterministic, grounded-in-the-fix's-own-data prompt - not an LLM call,
 *  so it's instant and never invents sources the fix doesn't already cite. */
function buildPrompt(fix: FixRow, brand: string): string {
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

export type FixDetailTab = "todo" | "sources" | "prompt" | "draft" | "track";

export const FIX_DETAIL_TABS: { key: FixDetailTab; label: string }[] = [
  { key: "todo", label: "What to do" },
  { key: "sources", label: "Sources" },
  { key: "prompt", label: "Prompt" },
  { key: "draft", label: "Draft" },
  { key: "track", label: "Track" },
];

interface FixDetailPanelProps {
  fix: FixRow;
  brand: string;
  category: string;
  chart: FixChartData | null;
  tab: FixDetailTab;
  onStatusChange: (status: FixRow["status"]) => void;
}

export default function FixDetailPanel({ fix, brand, category, chart, tab, onStatusChange }: FixDetailPanelProps) {
  const [copied, setCopied] = useState(false);
  const [savingStatus, setSavingStatus] = useState(false);
  const [issueUrl, setIssueUrl] = useState(fix.issue_url);
  const [creatingIssue, setCreatingIssue] = useState(false);
  const [issueError, setIssueError] = useState<string | null>(null);
  const [pendingStatus, setPendingStatus] = useState<FixRow["status"] | null>(null);
  const [statusNote, setStatusNote] = useState("");
  const [draft, setDraft] = useState<string | null>(null);
  const [draftCopied, setDraftCopied] = useState(false);
  const [draftingAgent, setDraftingAgent] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [revising, setRevising] = useState(false);
  const [revisionFeedback, setRevisionFeedback] = useState("");
  const [showRevisionBox, setShowRevisionBox] = useState(false);
  const [draftPushed, setDraftPushed] = useState(false);
  const prompt = buildPrompt(fix, brand);

  async function handleDraft() {
    if (draftingAgent) return;
    setDraftingAgent(true);
    setDraftError(null);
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
      if (!res.ok || !json.ok) {
        setDraftError(json?.error || "Failed to generate a draft");
      } else {
        setDraft(json.draft);
      }
    } catch (err) {
      setDraftError((err as Error).message);
    } finally {
      setDraftingAgent(false);
    }
  }

  async function handleCopyDraft() {
    if (!draft) return;
    try {
      await navigator.clipboard.writeText(draft);
      setDraftCopied(true);
      setTimeout(() => setDraftCopied(false), 2000);
    } catch {
      // Clipboard API may be unavailable - no-op.
    }
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API may be unavailable (e.g. insecure context) - no-op.
    }
  }

  async function handleStatusChange(next: FixRow["status"], note?: string) {
    if (next === fix.status || savingStatus) return;
    // open->in_progress and in_progress->done need a short note first - ask
    // for it inline instead of letting the status move with no context.
    const needsNote = (next === "in_progress" || next === "done") && !note;
    if (needsNote) {
      setPendingStatus(next);
      setStatusNote("");
      return;
    }
    setPendingStatus(null);
    onStatusChange(next);
    setSavingStatus(true);
    try {
      const res = await fetch("/api/fixes/status", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, fixTitle: fix.title, status: next, note }),
      });
      if (!res.ok) onStatusChange(fix.status);
    } catch {
      onStatusChange(fix.status);
    } finally {
      setSavingStatus(false);
    }
  }

  async function handleCreateIssue() {
    if (creatingIssue) return;
    setCreatingIssue(true);
    setIssueError(null);
    try {
      const res = await fetch("/api/fixes/issue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Push the reviewed/revised draft itself when one exists, instead
        // of only ever the generic deterministic prompt - this is the
        // "push" step of the draft -> review -> revise -> push loop.
        body: JSON.stringify({ category, title: fix.title, body: draft ?? prompt }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setIssueError(json?.error || "Failed to create issue");
      } else {
        setIssueUrl(json.url);
        setDraftPushed(true);
      }
    } catch (err) {
      setIssueError((err as Error).message);
    } finally {
      setCreatingIssue(false);
    }
  }

  async function handleReviseDraft() {
    if (revising || !draft) return;
    setRevising(true);
    setDraftError(null);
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
          previousDraft: draft,
          feedback: revisionFeedback,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setDraftError(json?.error || "Failed to revise the draft");
      } else {
        setDraft(json.draft);
        setShowRevisionBox(false);
        setRevisionFeedback("");
        setDraftPushed(false);
      }
    } catch (err) {
      setDraftError((err as Error).message);
    } finally {
      setRevising(false);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold text-label">{fix.title}</h2>
        {fix.uplift_estimate && <p className="mt-1 text-xs text-caption">{fix.uplift_estimate}</p>}
      </div>

      {tab === "todo" && (
        <>
          <div>
            <div className="text-xs font-medium uppercase tracking-wide text-muted">What to do</div>
            <p className="mt-1 text-sm leading-relaxed text-ink">{fix.action}</p>
          </div>
          {fix.why && (
            <div>
              <div className="text-xs font-medium uppercase tracking-wide text-muted">Why it matters</div>
              <p className="mt-1 text-xs leading-relaxed text-muted">{fix.why}</p>
            </div>
          )}
          {chart && (
            <div>
              <div className="text-xs font-medium uppercase tracking-wide text-muted">{chart.title}</div>
              <div className="mt-2 rounded-lg border border-border bg-bg p-3">
                <FixImpactChart bars={chart.bars} />
              </div>
            </div>
          )}
        </>
      )}

      {tab === "sources" && (
        <div>
          {fix.model_urls.length === 0 ? (
            <p className="text-xs text-muted">No sources recorded for this fix.</p>
          ) : (
            <ul className="space-y-2">
              {fix.model_urls.map((u, i) => (
                <li key={i} className="rounded-md border border-border bg-bg p-2.5 text-xs">
                  <a href={u.url} target="_blank" rel="noreferrer noopener" className="font-mono text-accent hover:underline">
                    {u.url}
                  </a>
                  {u.note && <p className="mt-1 text-muted">{u.note}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === "prompt" && (
        <div>
          <div className="flex items-center justify-between">
            <div className="text-xs font-medium uppercase tracking-wide text-muted">Suggested prompt</div>
            <button
              type="button"
              onClick={handleCopy}
              className="flex items-center gap-1 text-[11px] text-muted transition hover:text-accent"
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <pre className="mt-1.5 whitespace-pre-wrap rounded-md border border-border bg-bg p-3 font-mono text-[11px] leading-relaxed text-ink">
            {prompt}
          </pre>
        </div>
      )}

      {tab === "draft" && (
        <div>
          <div className="flex items-center justify-between">
            <div className="text-xs font-medium uppercase tracking-wide text-muted">Agent-drafted content</div>
            {draft && (
              <button
                type="button"
                onClick={handleCopyDraft}
                className="flex items-center gap-1 text-[11px] text-muted transition hover:text-accent"
              >
                {draftCopied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {draftCopied ? "Copied" : "Copy"}
              </button>
            )}
          </div>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Has an agent write the actual replacement copy for this fix - ready to paste, grounded in the sources above.
          </p>
          {!draft && (
            <div className="mt-2">
              <PutAgentOnItButton category={category} localPrompt={prompt} onRunPlatform={handleDraft} />
              {draftingAgent && (
                <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted">
                  <Loader2 className="h-3 w-3 animate-spin" /> Agent is drafting…
                </p>
              )}
            </div>
          )}
          {draftError && <p className="mt-1 text-[11px] text-warning">{draftError}</p>}
          {draft && (
            <>
              <pre className="mt-1.5 whitespace-pre-wrap rounded-md border border-border bg-bg p-3 font-mono text-[11px] leading-relaxed text-ink">
                {draft}
              </pre>

              {showRevisionBox ? (
                <div className="mt-2 space-y-1.5 rounded-md border border-border bg-bg p-2.5">
                  <label className="text-[11px] font-medium text-ink">What should change?</label>
                  <textarea
                    autoFocus
                    value={revisionFeedback}
                    onChange={(e) => setRevisionFeedback(e.target.value)}
                    rows={2}
                    placeholder="e.g. Make the headline shorter, drop the comparison table"
                    className="w-full resize-none rounded-md border border-border bg-surface px-2 py-1.5 text-xs text-ink placeholder-muted outline-none focus:border-accent"
                  />
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowRevisionBox(false)}
                      className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted hover:text-ink"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleReviseDraft}
                      disabled={revising}
                      className="flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-ink hover:bg-accent/90 disabled:opacity-50"
                    >
                      {revising && <Loader2 className="h-3 w-3 animate-spin" />}
                      {revising ? "Revising…" : "Revise"}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-2 flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowRevisionBox(true)}
                    className="rounded-full border border-border px-2.5 py-1 text-[11px] font-medium text-muted transition hover:text-ink"
                  >
                    Request changes
                  </button>
                  {!issueUrl && (
                    <button
                      type="button"
                      onClick={handleCreateIssue}
                      disabled={creatingIssue}
                      className="flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-ink hover:bg-accent/90 disabled:opacity-50"
                    >
                      {creatingIssue && <Loader2 className="h-3 w-3 animate-spin" />}
                      {creatingIssue ? "Pushing…" : "Looks good - push it"}
                    </button>
                  )}
                  {draftPushed && <span className="self-center text-[11px] text-positive-ink">Pushed to GitHub ✓</span>}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {tab === "track" && (
        <div className="space-y-4">
          <div>
            <div className="text-xs font-medium uppercase tracking-wide text-muted">Status</div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {STATUS_OPTIONS.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  onClick={() => handleStatusChange(s.value)}
                  disabled={savingStatus}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
                    fix.status === s.value
                      ? "border-accent bg-accent text-accent-ink"
                      : "border-border bg-bg text-muted hover:text-ink"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
            {pendingStatus && (
              <div className="mt-2 space-y-1.5 rounded-md border border-border bg-bg p-2.5">
                <label className="text-[11px] font-medium text-ink">
                  {pendingStatus === "in_progress" ? "What are you working on?" : "What did you ship?"}
                </label>
                <textarea
                  autoFocus
                  value={statusNote}
                  onChange={(e) => setStatusNote(e.target.value)}
                  rows={2}
                  placeholder={
                    pendingStatus === "in_progress"
                      ? "e.g. Rewriting the pricing page copy to mention our SOC 2 status"
                      : "e.g. Published the updated page, linked the new comparison table"
                  }
                  className="w-full resize-none rounded-md border border-border bg-surface px-2 py-1.5 text-xs text-ink placeholder-muted outline-none focus:border-accent"
                />
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPendingStatus(null)}
                    className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted hover:text-ink"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStatusChange(pendingStatus, statusNote.trim() || "(no details given)")}
                    disabled={!statusNote.trim() || savingStatus}
                    className="rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-ink hover:bg-accent/90 disabled:opacity-50"
                  >
                    Confirm
                  </button>
                </div>
              </div>
            )}
            {!pendingStatus && fix.status === "in_progress" && fix.in_progress_note && (
              <p className="mt-1.5 text-[11px] text-muted">Working on: {fix.in_progress_note}</p>
            )}
            {!pendingStatus && fix.status === "done" && fix.done_note && (
              <p className="mt-1.5 text-[11px] text-muted">Shipped: {fix.done_note}</p>
            )}
          </div>

          <div>
            <div className="text-xs font-medium uppercase tracking-wide text-muted">Push to tracker</div>
            {issueUrl ? (
              <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-positive-ink">
                <GitBranch className="h-3.5 w-3.5" />
                Pushed to GitHub - an admin can view/manage it from the admin dashboard.
              </p>
            ) : (
              <button
                type="button"
                onClick={handleCreateIssue}
                disabled={creatingIssue}
                className="mt-1.5 flex items-center gap-1.5 rounded-md border border-border bg-bg px-2.5 py-1.5 text-xs font-medium text-ink transition hover:border-accent hover:text-accent disabled:opacity-50"
              >
                {creatingIssue ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <GitBranch className="h-3.5 w-3.5" />}
                {creatingIssue ? "Creating issue…" : "Create GitHub issue"}
              </button>
            )}
            {issueError && (
              <p className="mt-1 text-[11px] text-warning">
                {issueError} Couldn't push to GitHub - use the Status buttons above to track this fix manually instead.
              </p>
            )}
          </div>

          <div>
            <div className="text-xs font-medium uppercase tracking-wide text-muted">Stuck?</div>
            <p className="mt-1 text-xs text-muted">No one in-house to ship this one? Loop in the Agent Squared team.</p>
            <div className="mt-1.5">
              <RescueButton category={category} fixTitle={fix.title} variant="inline" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
