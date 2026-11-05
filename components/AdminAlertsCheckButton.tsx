"use client";

import { useState } from "react";
import { Radar, Loader2 } from "lucide-react";

/** Manual trigger for the same check the scheduled GitHub Actions job runs
 *  daily (see .github/workflows/visibility-alerts.yml) - lets an admin run
 *  it on demand instead of waiting for the next scheduled run. */
export default function AdminAlertsCheckButton() {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  async function handleCheck() {
    setRunning(true);
    setResult(null);
    try {
      const res = await fetch("/api/alerts/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setResult(json?.error || "Failed to run check");
        return;
      }
      const alerted = (json.results ?? []).filter((r: { alerted: boolean }) => r.alerted);
      setResult(
        alerted.length === 0
          ? `Checked ${json.results?.length ?? 0} categories - nothing notable.`
          : `Alerted on ${alerted.length}: ${alerted.map((a: { category: string }) => a.category).join(", ")}`
      );
    } catch (err) {
      setResult((err as Error).message);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={handleCheck}
        disabled={running}
        className="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-medium text-ink transition hover:border-accent hover:text-accent disabled:opacity-50"
      >
        {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Radar className="h-3.5 w-3.5" />}
        {running ? "Checking…" : "Check visibility alerts now"}
      </button>
      {result && <span className="text-xs text-muted">{result}</span>}
    </div>
  );
}
