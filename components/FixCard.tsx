"use client";

import { useState } from "react";
import { ChevronDown, Copy, Check, GitBranch, Loader2 } from "lucide-react";
import TagChip from "./TagChip";
import FixImpactChart from "./FixImpactChart";
import type { FixRow } from "@/lib/queries";

export interface FixChartData {
  title: string;
  bars: { label: string; value: number; highlight?: boolean }[];
}

interface FixCardProps {
  fix: FixRow;
  brand: string;
  category: string;
  chart: FixChartData | null;
}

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

export default function FixCard({ fix, brand, category, chart }: FixCardProps) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState(fix.status);
  const [savingStatus, setSavingStatus] = useState(false);
  const [issueUrl, setIssueUrl] = useState(fix.issue_url);
  const [creatingIssue, setCreatingIssue] = useState(false);
  const [issueError, setIssueError] = useState<string | null>(null);
  const prompt = buildPrompt(fix, brand);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API may be unavailable (e.g. insecure context) - no-op.
    }
  }

  async function handleStatusChange(next: FixRow["status"]) {
    if (next === status || savingStatus) return;
    const prev = status;
    setStatus(next);
    setSavingStatus(true);
    try {
      const res = await fetch("/api/fixes/status", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, fixTitle: fix.title, status: next }),
      });
      if (!res.ok) setStatus(prev);
    } catch {
      setStatus(prev);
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
        body: JSON.stringify({ category, title: fix.title, body: prompt }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setIssueError(json?.error || "Failed to create issue");
      } else {
        setIssueUrl(json.url);
      }
    } catch (err) {
      setIssueError((err as Error).message);
    } finally {
      setCreatingIssue(false);
    }
  }

  return (
    <div className="rounded-lg border border-border bg-surface p-5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full flex-wrap items-start justify-between gap-2 text-left"
      >
        <div className="flex items-center gap-3">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-semibold text-accent-ink">
            {fix.rank}
          </span>
          <h2 className="text-base font-semibold text-ink">{fix.title}</h2>
        </div>
        <div className="flex items-center gap-2">
          {fix.surface_tag && <TagChip tag={fix.surface_tag} />}
          {fix.uplift_estimate && (
            <span className="rounded-full border border-positive/30 bg-positive/10 px-2 py-0.5 text-[11px] font-medium text-positive">
              {fix.uplift_estimate}
            </span>
          )}
          <span
            className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
              status === "done"
                ? "border-positive/30 bg-positive/10 text-positive"
                : status === "in_progress"
                ? "border-warning/30 bg-warning/10 text-warning"
                : status === "ignored"
                ? "border-border bg-bg text-muted"
                : "border-accent/30 bg-accent/10 text-accent"
            }`}
          >
            {STATUS_OPTIONS.find((s) => s.value === status)?.label}
          </span>
          <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} />
        </div>
      </button>

      {open && (
        <div className="mt-4 space-y-4 border-t border-border pl-10 pt-4">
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
                    status === s.value
                      ? "border-accent bg-accent text-accent-ink"
                      : "border-border bg-bg text-muted hover:text-ink"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-xs font-medium uppercase tracking-wide text-muted">What to do</div>
            <p className="mt-1 text-sm leading-relaxed text-ink">{fix.action}</p>
          </div>

          {fix.model_urls.length > 0 && (
            <div>
              <div className="text-xs font-medium uppercase tracking-wide text-muted">Sources to reference</div>
              <ul className="mt-1.5 space-y-1">
                {fix.model_urls.map((u, i) => (
                  <li key={i} className="text-xs">
                    <a
                      href={u.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="font-mono text-accent hover:underline"
                    >
                      {u.url}
                    </a>
                    {u.note && <span className="text-muted"> - {u.note}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {fix.why && (
            <div>
              <div className="text-xs font-medium uppercase tracking-wide text-muted">Why it matters</div>
              <p className="mt-1 text-xs leading-relaxed text-muted">{fix.why}</p>
            </div>
          )}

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

          <div>
            <div className="flex items-center justify-between">
              <div className="text-xs font-medium uppercase tracking-wide text-muted">Push to tracker</div>
            </div>
            {issueUrl ? (
              <a
                href={issueUrl}
                target="_blank"
                rel="noreferrer noopener"
                className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline"
              >
                <GitBranch className="h-3.5 w-3.5" />
                View GitHub issue
              </a>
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
            {issueError && <p className="mt-1 text-[11px] text-warning">{issueError}</p>}
          </div>

          {chart && (
            <div>
              <div className="text-xs font-medium uppercase tracking-wide text-muted">{chart.title}</div>
              <div className="mt-2 rounded-lg border border-border bg-bg p-3">
                <FixImpactChart bars={chart.bars} />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
