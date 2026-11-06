"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, X, Activity } from "lucide-react";
import { THead, TBody, TR, TH, TD } from "./Table";
import { SkeletonLines } from "./Skeleton";

interface JobRun {
  trigger: string;
  status: string;
  detail: string | null;
  ran_at: string;
}

/** Admin Monitoring -> Jobs tab: pass/fail history for scheduled/background
 *  jobs (currently just the daily visibility-alerts cron) - lets an admin
 *  confirm the cron is actually firing instead of guessing. */
export default function AdminJobsTable() {
  const [runs, setRuns] = useState<JobRun[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const res = await fetch("/api/admin/monitoring/jobs");
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) {
        setError(json?.error || "Failed to load job runs.");
        return;
      }
      setRuns(json.runs);
    })();
  }, []);

  if (error) return <p className="text-sm text-warning">{error}</p>;
  if (!runs) return <SkeletonLines count={5} />;

  const lastRun = runs[0] ?? null;

  return (
    <div className="space-y-4">
      {lastRun ? (
        <div
          className={`flex items-center gap-2.5 rounded-lg border p-3 text-sm font-medium ${
            lastRun.status === "success" ? "border-positive/40 bg-positive/10 text-positive-ink" : "border-warning/40 bg-warning/10 text-warning-ink"
          }`}
        >
          {lastRun.status === "success" ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <X className="h-4 w-4 shrink-0" />}
          visibility-alerts last ran {new Date(lastRun.ran_at).toLocaleString()} ({lastRun.trigger}) -{" "}
          {lastRun.detail ?? (lastRun.status === "success" ? "ok" : "failed")}
        </div>
      ) : (
        <p className="text-sm text-muted">No job runs recorded yet - run the alerts check once to populate this.</p>
      )}

      <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
        <table className="w-full border-collapse text-sm">
          <THead>
            <TR>
              <TH className="!px-3">Status</TH>
              <TH className="!px-3">Trigger</TH>
              <TH className="!px-3">Detail</TH>
              <TH className="!px-3">Ran at</TH>
            </TR>
          </THead>
          <TBody>
            {runs.map((r, i) => (
              <TR key={i} className="transition-colors hover:bg-bg/60">
                <TD className="!px-3">
                  {r.status === "success" ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-positive-soft px-2 py-0.5 text-xs font-medium text-positive-ink">
                      <CheckCircle2 className="h-3 w-3" />
                      Success
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning-ink">
                      <X className="h-3 w-3" />
                      Failed
                    </span>
                  )}
                </TD>
                <TD className="!px-3 text-muted">{r.trigger}</TD>
                <TD className="!px-3 text-muted">{r.detail ?? "—"}</TD>
                <TD className="!px-3 text-muted">{new Date(r.ran_at).toLocaleString()}</TD>
              </TR>
            ))}
          </TBody>
        </table>
        {runs.length === 0 && (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <Activity className="h-6 w-6 text-muted" />
            <p className="text-sm text-muted">No runs yet.</p>
          </div>
        )}
      </div>
    </div>
  );
}
