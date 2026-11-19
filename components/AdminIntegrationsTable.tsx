"use client";

import { useEffect, useState } from "react";
import { Plug, Activity } from "lucide-react";
import { THead, TBody, TR, TH, TD } from "./Table";
import { SkeletonLines } from "./Skeleton";
import StatTile from "./StatTile";
import { timeAgo } from "@/lib/format";

interface McpIntegration {
  category: string;
  connectedAt: string;
  lastUsedAt: string | null;
  callsToday: number;
}

/** Admin Monitoring -> Integrations tab: every category that has ever
 *  generated an AgentSq Plugin (MCP) token, whether their LLM has actually
 *  checked in, and how much it's been used today - the cross-category view
 *  that each category's own Plugin page can't show on its own. */
export default function AdminIntegrationsTable() {
  const [rows, setRows] = useState<McpIntegration[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const res = await fetch("/api/admin/monitoring/integrations");
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) {
        setError(json?.error || "Failed to load integrations.");
        return;
      }
      setRows(json.integrations);
    })();
  }, []);

  if (error) return <p className="text-sm text-warning">{error}</p>;
  if (!rows) return <SkeletonLines count={5} />;

  const live = rows.filter((r) => r.lastUsedAt && Date.now() - new Date(r.lastUsedAt).getTime() < 24 * 60 * 60 * 1000).length;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <StatTile label="Categories connected" value={String(rows.length)} accent />
        <StatTile label="Active in last 24h" value={String(live)} />
        <StatTile label="Total calls today" value={String(rows.reduce((n, r) => n + r.callsToday, 0))} />
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
        <table className="w-full border-collapse text-sm">
          <THead>
            <TR>
              <TH className="!px-3">Category</TH>
              <TH className="!px-3">Token generated</TH>
              <TH className="!px-3">Last used</TH>
              <TH className="!px-3">Calls today</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.category} className="transition-colors hover:bg-bg/60">
                <TD className="!px-3 font-medium text-ink">{r.category}</TD>
                <TD className="!px-3 text-muted">{new Date(r.connectedAt).toLocaleDateString()}</TD>
                <TD className="!px-3">
                  {r.lastUsedAt ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-positive-soft px-2 py-0.5 text-xs font-medium text-positive-ink">
                      <Plug className="h-3 w-3" />
                      {timeAgo(r.lastUsedAt)}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-neutral-soft px-2 py-0.5 text-xs font-medium text-muted">
                      Never
                    </span>
                  )}
                </TD>
                <TD className="!px-3 tabular-nums text-muted">{r.callsToday}</TD>
              </TR>
            ))}
          </TBody>
        </table>
        {rows.length === 0 && (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <Activity className="h-6 w-6 text-muted" />
            <p className="text-sm text-muted">No category has connected Agent Squared Plugin yet.</p>
          </div>
        )}
      </div>
    </div>
  );
}
