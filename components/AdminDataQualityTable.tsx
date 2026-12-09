"use client";

import { useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { THead, TBody, TR, TH, TD } from "./Table";
import { SkeletonLines } from "./Skeleton";
import StatTile from "./StatTile";
import { timeAgo } from "@/lib/format";
import { KIND_LABELS, type IssueKind } from "@/lib/dataQuality";
import type { StoredIssue } from "@/lib/dataQualityChecks";

const KIND_STYLES: Record<IssueKind, string> = {
  ingest_rejected: "bg-rival-soft text-rival-ink",
  odd_retest: "bg-warning-soft text-warning-ink",
  drop_to_zero: "bg-rival-soft text-rival-ink",
  empty_run: "bg-neutral-soft text-muted",
};

/** Admin Monitoring -> Data quality tab (ADM-10): rejected session files,
 *  retests that compare the data with itself, drops to zero and runs with no
 *  sessions, each with the client, the file or record, and why. An issue
 *  clears itself once it's no longer found; Dismiss is for ones that aren't
 *  a problem. */
export default function AdminDataQualityTable() {
  const [issues, setIssues] = useState<StoredIssue[] | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function load(closed = showClosed) {
    const res = await fetch(`/api/admin/monitoring/data-quality${closed ? "?closed=1" : ""}`);
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.ok === false) {
      setError(json?.error || "Failed to load data quality issues.");
      return;
    }
    setError(null);
    setIssues(json.issues);
  }

  useEffect(() => {
    load(showClosed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showClosed]);

  async function checkNow() {
    setRunning(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/monitoring/data-quality", { method: "POST" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) throw new Error(json?.error || "The check failed.");
      setMessage(json.fresh.length > 0 ? `${json.fresh.length} new issue${json.fresh.length === 1 ? "" : "s"}${json.emailed ? "; the team was emailed" : ""}.` : "Checked. Nothing new.");
      await load();
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setRunning(false);
    }
  }

  async function dismiss(issue: StoredIssue) {
    if (!confirm(`Dismiss "${issue.subject}"? It won't show again, even if it's found again.`)) return;
    const res = await fetch("/api/admin/monitoring/data-quality", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: issue.id }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.ok === false) setMessage(json?.error || "Couldn't dismiss it.");
    await load();
  }

  if (error) return <p className="text-sm text-warning">{error}</p>;
  if (!issues) return <SkeletonLines count={5} />;

  const open = issues.filter((i) => !i.resolved_at && !i.dismissed_at);
  const count = (kind: IssueKind) => open.filter((i) => i.kind === kind).length;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label={KIND_LABELS.ingest_rejected} value={String(count("ingest_rejected"))} accent />
        <StatTile label={KIND_LABELS.odd_retest} value={String(count("odd_retest"))} />
        <StatTile label={KIND_LABELS.drop_to_zero} value={String(count("drop_to_zero"))} />
        <StatTile label={KIND_LABELS.empty_run} value={String(count("empty_run"))} />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={checkNow}
          disabled={running}
          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:border-accent disabled:opacity-50"
        >
          {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Check now
        </button>
        <label className="flex items-center gap-1.5 text-xs text-muted">
          <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />
          Show resolved and dismissed
        </label>
        <span className="text-xs text-muted">{message ?? "Checked daily, and on every ingest. The team is emailed about new issues."}</span>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
        <table className="w-full border-collapse text-sm">
          <THead>
            <TR>
              <TH className="!px-3">Client</TH>
              <TH className="!px-3">Issue</TH>
              <TH className="!px-3">File or record</TH>
              <TH className="!px-3">Why</TH>
              <TH className="!px-3">First seen</TH>
              <TH className="!px-3 text-right" aria-label="Actions" />
            </TR>
          </THead>
          <TBody>
            {issues.length === 0 ? (
              <TR>
                <TD className="!px-3 py-8 text-center text-muted" colSpan={6}>
                  No data quality issues{showClosed ? "" : " open"}.
                </TD>
              </TR>
            ) : (
              issues.map((i) => (
                <TR key={i.id} className={i.resolved_at || i.dismissed_at ? "opacity-60" : undefined}>
                  <TD className="!px-3 font-medium text-ink">{i.category}</TD>
                  <TD className="!px-3">
                    <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${KIND_STYLES[i.kind]}`}>{KIND_LABELS[i.kind]}</span>
                  </TD>
                  <TD className="!px-3 max-w-[220px] break-words font-mono text-[11px] text-muted">{i.subject}</TD>
                  <TD className="!px-3 max-w-[420px] text-xs text-muted">{i.reason}</TD>
                  <TD className="!px-3 whitespace-nowrap text-xs text-muted" title={new Date(i.first_seen_at).toLocaleString()}>
                    {timeAgo(i.first_seen_at)}
                  </TD>
                  <TD className="!px-3 text-right text-xs">
                    {i.dismissed_at ? (
                      <span className="text-muted">Dismissed</span>
                    ) : i.resolved_at ? (
                      <span className="text-muted">Resolved</span>
                    ) : (
                      <button type="button" onClick={() => dismiss(i)} className="text-muted hover:text-ink">
                        Dismiss
                      </button>
                    )}
                  </TD>
                </TR>
              ))
            )}
          </TBody>
        </table>
      </div>
    </div>
  );
}
