"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { UserCog } from "lucide-react";
import { THead, TBody, TR, TH, TD, TableContainer } from "./Table";
import { SkeletonLines } from "./Skeleton";
import EmptyState from "./EmptyState";
import StatTile from "./StatTile";
import SalesResults from "./SalesResults";
import { formatUsd } from "@/lib/costEstimates";
import { pct } from "@/lib/format";
import type { AdminOverview as Overview } from "@/lib/adminOverview";

const TABS = [
  { key: "clients", label: "Clients" },
  { key: "pipeline", label: "Fix pipeline" },
  { key: "workload", label: "Activation workload" },
  { key: "spend", label: "Estimated spend" },
  { key: "sales", label: "Results for sales" },
  { key: "usage", label: "Usage" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

const STATUS_STYLES: Record<string, string> = {
  active: "bg-positive-soft text-positive-ink",
  suspended: "bg-warning-soft text-warning-ink",
  canceled: "bg-neutral-soft text-muted",
  "no login": "bg-neutral-soft text-muted",
};

function when(iso: string | null): string {
  if (!iso) return "never";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "never" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/** ADM-01, 02, 06, 07, 09 and 11: the admin's cross-client view. */
export default function AdminOverview() {
  const [data, setData] = useState<(Overview & { ok: true }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>("clients");
  const [viewing, setViewing] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/admin/overview")
      .then((r) => r.json())
      .then((j) => {
        if (!live) return;
        if (j?.ok) setData(j);
        else setError(j?.error || "Couldn't load the overview.");
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, []);

  async function viewAsClient(category: string) {
    setViewing(category);
    try {
      const res = await fetch("/api/admin/view-as", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || j?.ok === false) throw new Error(j?.error || "Couldn't switch to the client view.");
      window.location.href = `/overview?category=${encodeURIComponent(category)}`;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setViewing(null);
    }
  }

  if (error) return <div className="rounded-lg border border-border bg-surface p-4 text-sm text-negative-ink">{error}</div>;
  if (!data) return <SkeletonLines count={6} />;

  const real = data.clients.filter((c) => !c.isDemo);
  const totalUsd = data.spend.reduce((n, s) => n + s.totalUsd, 0);
  const openRequests = data.workload.reduce((n, w) => n + w.open, 0);

  return (
    <div>
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Clients" value={String(real.length)} />
        <StatTile label="Open fixes" value={String(data.clients.reduce((n, c) => n + c.fixesOpen, 0))} />
        <StatTile label="Open activation requests" value={String(openRequests)} />
        <StatTile label="Estimated spend to date" value={formatUsd(totalUsd)} />
      </div>

      <div className="mb-4 flex flex-wrap gap-1.5">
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

      {tab === "clients" &&
        (data.clients.length === 0 ? (
          <EmptyState title="No clients yet" message="Add a client from the Clients page and it will show up here." action={{ label: "Go to Clients", href: "/admin/clients" }} />
        ) : (
          <TableContainer>
            <THead>
              <TR>
                <TH>Client</TH>
                <TH>Login</TH>
                <TH>Sessions</TH>
                <TH>Last run</TH>
                <TH>Open fixes</TH>
                <TH>Done</TH>
                <TH>{""}</TH>
              </TR>
            </THead>
            <TBody>
              {data.clients.map((c) => (
                <TR key={c.category}>
                  <TD>
                    <div className="font-medium text-ink">{c.brand}</div>
                    <div className="text-xs text-muted">
                      {c.category}
                      {c.isDemo ? " · demo" : ""}
                    </div>
                  </TD>
                  <TD>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[c.status]}`}>{c.status}</span>
                  </TD>
                  <TD className="tabular-nums">{c.sessions}</TD>
                  <TD>{when(c.lastRunAt)}</TD>
                  <TD className="tabular-nums">{c.fixesOpen}</TD>
                  <TD className="tabular-nums">{c.fixesDone}</TD>
                  <TD>
                    <button
                      type="button"
                      onClick={() => viewAsClient(c.category)}
                      disabled={viewing === c.category}
                      title="Open this client's dashboard exactly as they see it, read-only"
                      className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-xs text-ink hover:bg-bg disabled:opacity-50"
                    >
                      <UserCog size={12} />
                      View as client
                    </button>
                  </TD>
                </TR>
              ))}
            </TBody>
          </TableContainer>
        ))}

      {tab === "pipeline" && (
        <TableContainer>
          <THead>
            <TR>
              <TH>Client</TH>
              <TH>Not started</TH>
              <TH>In progress</TH>
              <TH>Draft returned</TH>
              <TH>Implemented</TH>
              <TH>Done</TH>
              <TH>Ignored</TH>
            </TR>
          </THead>
          <TBody>
            {data.pipeline.map((p) => (
              <TR key={p.category}>
                <TD className="font-medium text-ink">{p.brand}</TD>
                <TD className="tabular-nums">{p.notStarted}</TD>
                <TD className="tabular-nums">{p.inProgress}</TD>
                <TD className="tabular-nums">{p.draftReturned}</TD>
                <TD className="tabular-nums">{p.implemented}</TD>
                <TD className="tabular-nums">{p.done}</TD>
                <TD className="tabular-nums">{p.ignored}</TD>
              </TR>
            ))}
          </TBody>
        </TableContainer>
      )}

      {tab === "workload" &&
        (data.workload.length === 0 ? (
          <EmptyState title="No activation requests yet" message="When a client asks the AgentSq team to carry out a fix, it appears here with who owns it." action={{ label: "Open the activation queue", href: "/activation" }} />
        ) : (
          <TableContainer>
            <THead>
              <TR>
                <TH>Owner</TH>
                <TH>Open</TH>
                <TH>Urgent</TH>
                <TH>Resolved</TH>
                <TH>Oldest open</TH>
              </TR>
            </THead>
            <TBody>
              {data.workload.map((w) => (
                <TR key={w.ownerId ?? "unassigned"}>
                  <TD className="font-medium text-ink">{w.owner}</TD>
                  <TD className="tabular-nums">{w.open}</TD>
                  <TD className="tabular-nums">{w.urgent}</TD>
                  <TD className="tabular-nums">{w.resolved}</TD>
                  <TD>{when(w.oldestOpenAt)}</TD>
                </TR>
              ))}
            </TBody>
          </TableContainer>
        ))}

      {tab === "spend" && (
        <>
          <p className="mb-3 max-w-3xl text-xs leading-relaxed text-muted">
            These are estimates, not bills. The database doesn&apos;t record what each call cost, so each study session and each AI action is
            priced at a set rate (see <code>lib/costEstimates.ts</code>). Compare against the OpenRouter and Brave invoices.
          </p>
          <TableContainer>
            <THead>
              <TR>
                <TH>Client</TH>
                <TH>Coding-agent sessions</TH>
                <TH>Model sessions</TH>
                <TH>Study</TH>
                <TH>AI actions</TH>
                <TH>Total</TH>
              </TR>
            </THead>
            <TBody>
              {data.spend.map((s) => (
                <TR key={s.category}>
                  <TD className="font-medium text-ink">{s.brand}</TD>
                  <TD className="tabular-nums">{s.codingSessions}</TD>
                  <TD className="tabular-nums">{s.modelSessions}</TD>
                  <TD className="tabular-nums">{formatUsd(s.studyUsd)}</TD>
                  <TD className="tabular-nums">
                    {s.aiActions} ({formatUsd(s.actionUsd)})
                  </TD>
                  <TD className="font-medium tabular-nums text-ink">{formatUsd(s.totalUsd)}</TD>
                </TR>
              ))}
            </TBody>
          </TableContainer>
        </>
      )}

      {tab === "usage" &&
        (!data.usage.available ? (
          <EmptyState
            title="Usage isn't being recorded yet"
            message="Run the latest db/supabase-migration.sql in Supabase to create the page_views table. Page opens are recorded from then on."
          />
        ) : (
          <>
            <p className="mb-3 max-w-3xl text-xs leading-relaxed text-muted">
              Page opens by client logins. Team and read-only logins are counted separately ({data.usage.staffViews7d} in the last 7 days), and
              an admin viewing as a client is not counted. Each open stores the login&apos;s id, role, client and page, never an email.
            </p>
            <TableContainer>
              <THead>
                <TR>
                  <TH>Client</TH>
                  <TH>Opens (7 days)</TH>
                  <TH>Opens (30 days)</TH>
                  <TH>People (7 / 30 days)</TH>
                  <TH>Last seen</TH>
                  <TH>Most opened</TH>
                </TR>
              </THead>
              <TBody>
                {data.usage.rows.map((u) => (
                  <TR key={u.category}>
                    <TD className="font-medium text-ink">{u.brand}</TD>
                    <TD className="tabular-nums">{u.views7d}</TD>
                    <TD className="tabular-nums">{u.views30d}</TD>
                    <TD className="tabular-nums">
                      {u.activeUsers7d} / {u.activeUsers30d}
                    </TD>
                    <TD>{when(u.lastSeenAt)}</TD>
                    <TD className="text-xs text-muted">{u.topPages.map((p) => `${p.path} (${p.views})`).join(", ") || "-"}</TD>
                  </TR>
                ))}
              </TBody>
            </TableContainer>
          </>
        ))}

      {tab === "sales" && <SalesResults />}
      {tab === "sales" && (
        <TableContainer>
          <THead>
            <TR>
              <TH>Client</TH>
              <TH>Sessions</TH>
              <TH>Named</TH>
              <TH>Chosen first</TH>
              <TH>Internal summary</TH>
            </TR>
          </THead>
          <TBody>
            {data.sales.map((s) => (
              <TR key={s.category}>
                <TD>
                  <Link href={`/overview?category=${s.category}`} className="font-medium text-ink hover:underline">
                    {s.brand}
                  </Link>
                  {s.isDemo && <span className="ml-1.5 text-xs text-muted">demo</span>}
                </TD>
                <TD className="tabular-nums">{s.sessions}</TD>
                <TD className="tabular-nums">{s.seenPct == null ? "-" : pct(s.seenPct)}</TD>
                <TD className="tabular-nums">{s.installedPct == null ? "-" : pct(s.installedPct)}</TD>
                <TD className="max-w-md text-xs leading-snug text-muted">{s.headline}</TD>
              </TR>
            ))}
          </TBody>
        </TableContainer>
      )}
    </div>
  );
}
