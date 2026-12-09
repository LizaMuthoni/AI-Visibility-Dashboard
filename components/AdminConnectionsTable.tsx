"use client";

import { useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { THead, TBody, TR, TH, TD } from "./Table";
import { SkeletonLines } from "./Skeleton";
import StatTile from "./StatTile";
import { timeAgo } from "@/lib/format";
import {
  CLIENT_CONNECTIONS,
  PLATFORM_CATEGORY,
  PLATFORM_CONNECTIONS,
  STATE_LABELS,
  type ConnectionCheck,
  type ConnectionState,
} from "@/lib/connectionStatus";

const STATE_STYLES: Record<ConnectionState, string> = {
  connected: "bg-positive-soft text-positive-ink",
  expired: "bg-warning-soft text-warning-ink",
  failing: "bg-rival-soft text-rival-ink",
  not_set_up: "text-caption",
};

function StateBadge({ check }: { check: ConnectionCheck | undefined }) {
  if (!check) return <span className="text-xs text-caption">Not checked yet</span>;
  return (
    <span
      title={`${check.message} (checked ${timeAgo(check.checked_at)})`}
      className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${STATE_STYLES[check.state]}`}
    >
      {STATE_LABELS[check.state]}
    </span>
  );
}

/** Admin Monitoring -> Connections tab (ADM-08): for every client, whether
 *  each tool they connected still works, from the daily connection check;
 *  plus AgentSq's own GitHub token. Hover a badge for the reason. */
export default function AdminConnectionsTable() {
  const [categories, setCategories] = useState<{ slug: string; brand: string }[] | null>(null);
  const [checks, setChecks] = useState<ConnectionCheck[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function load() {
    const res = await fetch("/api/admin/monitoring/connections");
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.ok === false) {
      setError(json?.error || "Failed to load connections.");
      return;
    }
    setCategories(json.categories);
    setChecks(json.checks);
  }

  useEffect(() => {
    load();
  }, []);

  async function checkNow() {
    setRunning(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/monitoring/connections", { method: "POST" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) throw new Error(json?.error || "The check failed.");
      setMessage(
        json.broken.length > 0
          ? `${json.broken.length} connection${json.broken.length === 1 ? "" : "s"} just stopped working${json.alerted ? "; the team was emailed" : ""}.`
          : "Checked. Nothing new is broken."
      );
      await load();
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setRunning(false);
    }
  }

  if (error) return <p className="text-sm text-warning">{error}</p>;
  if (!categories) return <SkeletonLines count={5} />;

  const byKey = new Map(checks.map((c) => [`${c.category}:${c.provider}`, c]));
  const clientChecks = checks.filter((c) => c.category !== PLATFORM_CATEGORY);
  const notWorking = clientChecks.filter((c) => c.state === "failing" || c.state === "expired").length;
  const connected = clientChecks.filter((c) => c.state === "connected").length;
  const lastRun = checks.map((c) => c.checked_at).sort().at(-1);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <StatTile label="Connections working" value={String(connected)} accent />
        <StatTile label="Expired or failing" value={String(notWorking)} />
        <StatTile label="Last checked" value={lastRun ? timeAgo(lastRun) : "Never"} />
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
        <span className="text-xs text-muted">
          {message ?? "Checked daily. The team is emailed when a connection that worked stops. Hover a status for the reason."}
        </span>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
        <table className="w-full border-collapse text-sm">
          <THead>
            <TR>
              <TH className="!px-3">Client</TH>
              {CLIENT_CONNECTIONS.map((c) => (
                <TH key={c.id} className="!px-3">
                  {c.label}
                </TH>
              ))}
            </TR>
          </THead>
          <TBody>
            {PLATFORM_CONNECTIONS.map((p) => (
              <TR key={p.id} className="bg-bg/40">
                <TD className="!px-3">
                  <div className="font-medium text-ink">AgentSq</div>
                  <div className="text-[11px] text-muted">{p.label}</div>
                </TD>
                <TD className="!px-3" colSpan={CLIENT_CONNECTIONS.length}>
                  <StateBadge check={byKey.get(`${PLATFORM_CATEGORY}:${p.id}`)} />
                  {byKey.get(`${PLATFORM_CATEGORY}:${p.id}`) && (
                    <span className="ml-2 text-xs text-muted">{byKey.get(`${PLATFORM_CATEGORY}:${p.id}`)!.message}</span>
                  )}
                </TD>
              </TR>
            ))}
            {categories.map((cat) => (
              <TR key={cat.slug}>
                <TD className="!px-3">
                  <div className="font-medium text-ink">{cat.brand}</div>
                  <div className="text-[11px] text-muted">{cat.slug}</div>
                </TD>
                {CLIENT_CONNECTIONS.map((c) => (
                  <TD key={c.id} className="!px-3">
                    <StateBadge check={byKey.get(`${cat.slug}:${c.id}`)} />
                  </TD>
                ))}
              </TR>
            ))}
          </TBody>
        </table>
      </div>
    </div>
  );
}
