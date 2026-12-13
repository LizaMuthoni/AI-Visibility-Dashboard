"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { THead, TBody, TR, TH, TD } from "./Table";
import { SkeletonLines } from "./Skeleton";
import StatTile from "./StatTile";
import { timeAgo } from "@/lib/format";
import { DEFAULT_STALE_DAYS, STALE_DAY_CHOICES, type HealthRow } from "@/lib/clientHealth";

/** Admin Monitoring -> Health tab (IMP-11): one row per client, so an admin
 *  can see in one screen which clients have stale data or failed runs.
 *  Clients with failures come first, then stale ones. Demo clients are
 *  hidden unless asked for, since nobody refreshes them. */
export default function AdminHealthTable() {
  const [rows, setRows] = useState<HealthRow[] | null>(null);
  const [staleDays, setStaleDays] = useState<number>(DEFAULT_STALE_DAYS);
  const [showDemo, setShowDemo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch(`/api/admin/monitoring/health?days=${staleDays}`);
      const json = await res.json().catch(() => ({}));
      if (cancelled) return;
      if (!res.ok || json?.ok === false) {
        setError(json?.error || "Failed to load client health.");
        return;
      }
      setError(null);
      setRows(json.clients);
    })();
    return () => {
      cancelled = true;
    };
  }, [staleDays]);

  if (error) return <p className="text-sm text-warning">{error}</p>;
  if (!rows) return <SkeletonLines count={5} />;

  const shown = rows.filter((r) => showDemo || !r.isDemo);
  const sum = (pick: (r: HealthRow) => number) => shown.reduce((n, r) => n + pick(r), 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Stale data" value={String(shown.filter((r) => r.stale).length)} caption={`No successful refresh in ${staleDays} days`} accent />
        <StatTile label="With failed runs" value={String(shown.filter((r) => r.failures.length > 0).length)} caption="Since their last successful refresh" />
        <StatTile label="Pending approvals" value={String(sum((r) => r.pendingApprovals))} />
        <StatTile label="Open activation requests" value={String(sum((r) => r.openActivations))} />
      </div>

      <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
        <label className="flex items-center gap-1.5">
          Stale after
          <select
            value={staleDays}
            onChange={(e) => setStaleDays(Number(e.target.value))}
            className="rounded-md border border-border bg-surface px-1.5 py-1 text-xs text-ink"
          >
            {STALE_DAY_CHOICES.map((d) => (
              <option key={d} value={d}>
                {d} days
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={showDemo} onChange={(e) => setShowDemo(e.target.checked)} />
          Show demo clients
        </label>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
        <table className="w-full border-collapse text-sm">
          <THead>
            <TR>
              <TH className="!px-3">Client</TH>
              <TH className="!px-3">Last refresh</TH>
              <TH className="!px-3">Last test run</TH>
              <TH className="!px-3">Failed runs</TH>
              <TH className="!px-3 text-right">Pending approvals</TH>
              <TH className="!px-3 text-right">Open activation requests</TH>
            </TR>
          </THead>
          <TBody>
            {shown.length === 0 ? (
              <TR>
                <TD className="!px-3 py-8 text-center text-muted" colSpan={6}>
                  No clients{showDemo ? "" : " (demo clients are hidden)"}.
                </TD>
              </TR>
            ) : (
              shown.map((r) => (
                <TR key={r.category}>
                  <TD className="!px-3 font-medium text-ink">
                    {r.brand}
                    {r.isDemo && <span className="ml-1.5 rounded-full bg-neutral-soft px-1.5 py-px text-[10px] font-medium text-muted">Demo</span>}
                  </TD>
                  <TD className="!px-3 whitespace-nowrap text-xs" title={r.lastRefreshAt ? new Date(r.lastRefreshAt).toLocaleString() : undefined}>
                    {r.stale ? (
                      <span className="rounded-full bg-warning-soft px-2 py-0.5 font-medium text-warning-ink">Stale · {timeAgo(r.lastRefreshAt)}</span>
                    ) : (
                      <span className="text-muted">{timeAgo(r.lastRefreshAt)}</span>
                    )}
                  </TD>
                  <TD className="!px-3 whitespace-nowrap text-xs text-muted" title={r.lastRunAt ? new Date(r.lastRunAt).toLocaleString() : undefined}>
                    {timeAgo(r.lastRunAt)}
                  </TD>
                  <TD className="!px-3 max-w-[420px] text-xs">
                    {r.failures.length === 0 ? (
                      <span className="text-muted">None</span>
                    ) : (
                      <details>
                        <summary className="cursor-pointer font-medium text-rival-ink">
                          {r.failures.length} failed · {r.failures[0].what.toLowerCase()} {timeAgo(r.failures[0].at)}
                        </summary>
                        <ul className="mt-1.5 space-y-1 text-muted">
                          {r.failures.map((f, i) => (
                            <li key={i}>
                              <span className="text-ink">{f.what}</span>, {timeAgo(f.at)}: {f.error}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </TD>
                  <TD className="!px-3 text-right text-xs">
                    {r.pendingApprovals > 0 ? (
                      <Link href={`/approvals?category=${r.category}`} className="font-medium text-accent hover:underline">
                        {r.pendingApprovals}
                      </Link>
                    ) : (
                      <span className="text-muted">0</span>
                    )}
                  </TD>
                  <TD className="!px-3 text-right text-xs">
                    {r.openActivations > 0 ? (
                      <Link href="/activation" className="font-medium text-accent hover:underline">
                        {r.openActivations}
                      </Link>
                    ) : (
                      <span className="text-muted">0</span>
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
