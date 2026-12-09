"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import AdminMonitoringTable from "./AdminMonitoringTable";
import AdminIntegrationsTable from "./AdminIntegrationsTable";
import AdminJobsTable from "./AdminJobsTable";
import AdminConnectionsTable from "./AdminConnectionsTable";
import AdminDataQualityTable from "./AdminDataQualityTable";
import AdminAuditTable from "./AdminAuditTable";
import AdminHealthTable from "./AdminHealthTable";

const TABS = [
  { key: "health", label: "Health" },
  { key: "signins", label: "Sign-ins" },
  { key: "integrations", label: "Integrations" },
  { key: "connections", label: "Connections" },
  { key: "data-quality", label: "Data quality" },
  { key: "audit", label: "Audit" },
  { key: "jobs", label: "Jobs" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

/** Tab switcher for the admin Monitoring page - keeps the concerns (who
 *  signed in, which clients have AgentSq Plugin connected, whether each
 *  client's tools still work, bad or odd data, who changed what, is the alerts cron actually firing) from
 *  piling into one undifferentiated table. Health (IMP-11) comes first: is
 *  data flowing for every client. ?tab= opens one directly, e.g.
 *  the connection alert email links to ?tab=connections. */
export default function AdminMonitoringTabs() {
  const requested = useSearchParams().get("tab");
  const [tab, setTab] = useState<TabKey>(TABS.some((t) => t.key === requested) ? (requested as TabKey) : "health");

  return (
    <div>
      <div className="mb-4 flex gap-1.5">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
              tab === t.key ? "border-accent bg-accent text-accent-ink" : "border-border bg-surface text-muted hover:text-ink"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "health" && <AdminHealthTable />}
      {tab === "signins" && <AdminMonitoringTable />}
      {tab === "integrations" && <AdminIntegrationsTable />}
      {tab === "connections" && <AdminConnectionsTable />}
      {tab === "data-quality" && <AdminDataQualityTable />}
      {tab === "audit" && <AdminAuditTable />}
      {tab === "jobs" && <AdminJobsTable />}
    </div>
  );
}
