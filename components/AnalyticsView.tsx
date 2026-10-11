"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Globe2, Quote, Radar, Pin, X } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import Collapsible from "./Collapsible";
import EmptyState from "./EmptyState";
import StatTile from "./StatTile";
import TagChip from "./TagChip";
import TrendChart from "./TrendChart";
import { Skeleton, SkeletonLines } from "./Skeleton";
import type { OverviewMetrics, EntityVisibility, AgentMetrics, SourceDomainMetrics, PageMetrics } from "@/lib/metrics";

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

const PIE_COLORS = [
  "var(--k-accent)",
  "var(--k-chart-neutral)",
  "var(--k-positive)",
  "var(--k-warning)",
  "#8884d8",
  "#82ca9d",
];

interface AnalyticsData {
  overview: OverviewMetrics | null;
  visibility: EntityVisibility[];
  agents: AgentMetrics[];
  sources: SourceDomainMetrics[];
  pages: PageMetrics[];
}

interface MetricsSnapshot {
  computed_at: string;
  n_sessions: number;
  brand_first_pct: number;
  brand_seen_pct: number;
  n_sites_read: number;
}

interface DashboardPin {
  id: string;
  category: string;
  label: string;
  created_at: string;
}

/** Shared analytics view (stat tiles + charts) used by the standalone
 *  /analytics page and the embedded "Analytics" tab inside Context Manager,
 *  so both stay in sync and there's only one implementation to maintain. */
export default function AnalyticsView({ category }: { category: string }) {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [snapshots, setSnapshots] = useState<MetricsSnapshot[]>([]);
  const [pins, setPins] = useState<DashboardPin[]>([]);
  const [loading, setLoading] = useState(true);
  const [pinning, setPinning] = useState(false);

  function loadPins() {
    fetch("/api/dashboards")
      .then((res) => res.json())
      .then((json) => setPins(json?.pins ?? []))
      .catch(() => setPins([]));
  }

  useEffect(() => {
    setLoading(true);
    Promise.all([
      fetch(`/api/analytics?category=${encodeURIComponent(category)}`).then((res) => res.json()),
      fetch(`/api/metrics-history?category=${encodeURIComponent(category)}`).then((res) => res.json()),
    ])
      .then(([analyticsJson, historyJson]) => {
        setData(analyticsJson);
        setSnapshots(historyJson?.snapshots ?? []);
      })
      .catch(() => {
        setData(null);
        setSnapshots([]);
      })
      .finally(() => setLoading(false));
    loadPins();
  }, [category]);

  async function handlePin() {
    if (!data?.overview || pinning) return;
    setPinning(true);
    try {
      const res = await fetch("/api/dashboards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, label: `${data.overview.brand_name} - ${new Date().toLocaleDateString()}` }),
      });
      if (res.ok) loadPins();
    } finally {
      setPinning(false);
    }
  }

  async function handleUnpin(id: string) {
    setPins((prev) => prev.filter((p) => p.id !== id));
    await fetch(`/api/dashboards?id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {});
  }

  if (loading) {
    return (
      <div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="rounded-lg border border-border bg-surface p-4">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="mt-3 h-8 w-16" />
              <SkeletonLines count={2} className="mt-3" />
            </div>
          ))}
        </div>
        <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
          {Array.from({ length: 2 }).map((_, i) => (
            <div key={i} className="rounded-lg border border-border bg-surface p-4">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="mt-3 h-48 w-full" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (!data?.overview) {
    return (
      <EmptyState
        title={`No data for "${category}" yet`}
        message="Run ingest + aggregate for this category to populate analytics."
      />
    );
  }

  const { overview, visibility, agents, sources, pages } = data;
  const topVisibility = visibility.slice(0, 6);
  const visibilityChartData = topVisibility.map((e) => ({
    name: e.name.length > 14 ? `${e.name.slice(0, 13)}…` : e.name,
    First: Math.round(e.first_pct * 100),
    Seen: Math.round(e.seen_pct * 100),
    isBrand: e.entity_id === overview.brand_entity_id,
  }));
  const agentChartData = agents.map((a) => ({ name: a.agent, value: a.count }));
  const topCitations = [...sources].sort((a, b) => b.pct_cited - a.pct_cited).slice(0, 6);
  const topPages = pages.slice(0, 6);

  return (
    <div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Brand first-pick"
          value={pct(overview.brand_first_pct)}
          accent
          caption="How often the brand is the recommended, position-1 vendor across all sessions."
        />
        <StatTile
          label="Brand seen"
          value={pct(overview.brand_seen_pct)}
          caption="How often the brand is named anywhere in the answer, at any position."
        />
        <StatTile
          label="Sessions analyzed"
          value={String(overview.n_sessions)}
          caption="Total buyer-question sessions replayed for this category."
        />
        <StatTile
          label="Sites read"
          value={String(overview.n_sites_read)}
          caption="Distinct domains agents opened while researching an answer."
        />
      </div>

      <div className="mt-6 space-y-4">
        <Collapsible
          title="Visibility over time"
          defaultOpen
          meta={<span className="text-xs text-muted">{snapshots.length} data point{snapshots.length === 1 ? "" : "s"}</span>}
        >
          {snapshots.length < 2 ? (
            <EmptyState
              title="Not enough history yet"
              message="Each ingest + aggregate run adds one data point here - check back after the next run to see a trend."
            />
          ) : (
            <TrendChart
              points={snapshots.map((s) => ({ date: s.computed_at, firstPct: s.brand_first_pct, seenPct: s.brand_seen_pct }))}
            />
          )}
        </Collapsible>

        <Collapsible
          title="Answer engine insights"
          defaultOpen
          meta={<span className="text-xs text-muted">Visibility · Platforms · Citation</span>}
        >
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-lg border border-border bg-bg p-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
                <Radar className="h-3.5 w-3.5" />
                Visibility
              </div>
              <p className="mt-1 text-xs text-muted">
                How often each vendor is recommended (first pick) vs. just mentioned (seen) across sessions.
              </p>
              {visibilityChartData.length === 0 ? (
                <EmptyState title="No visibility data yet" />
              ) : (
                <div className="mt-3 h-64 rounded-lg border border-border bg-surface p-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={visibilityChartData} layout="vertical" margin={{ left: 8, right: 16 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--k-border)" horizontal={false} />
                      <XAxis
                        type="number"
                        domain={[0, 100]}
                        tickFormatter={(v) => `${v}%`}
                        stroke="var(--k-muted)"
                        fontSize={11}
                      />
                      <YAxis type="category" dataKey="name" width={96} stroke="var(--k-muted)" fontSize={11} />
                      <Tooltip
                        contentStyle={{
                          background: "var(--k-popover)",
                          border: "1px solid var(--k-border)",
                          borderRadius: 8,
                          fontSize: 12,
                        }}
                        formatter={(value) => `${value}%`}
                      />
                      <Bar dataKey="Seen" fill="var(--k-chart-seen)" radius={[0, 4, 4, 0]} />
                      <Bar dataKey="First" fill="var(--k-accent)" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="rounded-lg border border-border bg-bg p-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
                <Globe2 className="h-3.5 w-3.5" />
                Platforms
              </div>
              <p className="mt-1 text-xs text-muted">Which coding agent ran each session, by share of total.</p>
              {agentChartData.length === 0 ? (
                <EmptyState title="No agent data yet" />
              ) : (
                <div className="mt-3 flex h-64 items-center rounded-lg border border-border bg-surface p-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={agentChartData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius="45%"
                        outerRadius="80%"
                        paddingAngle={2}
                      >
                        {agentChartData.map((_, i) => (
                          <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          background: "var(--k-popover)",
                          border: "1px solid var(--k-border)",
                          borderRadius: 8,
                          fontSize: 12,
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="shrink-0 space-y-1.5 pr-2 text-xs">
                    {agentChartData.map((a, i) => (
                      <div key={a.name} className="flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }}
                        />
                        <span className="text-ink">{a.name}</span>
                        <span className="text-muted">{a.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-lg border border-border bg-bg p-4 lg:col-span-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
                <Quote className="h-3.5 w-3.5" />
                Citation
              </div>
              <p className="mt-1 text-xs text-muted">Sources agents cite most often when answering.</p>
              {topCitations.length === 0 ? (
                <EmptyState title="No sources read yet" />
              ) : (
                <div className="mt-3 divide-y divide-border rounded-lg border border-border bg-surface">
                  {topCitations.map((s) => (
                    <div key={s.domain} className="flex items-center justify-between gap-3 px-3 py-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-xs text-ink">{s.domain}</span>
                        <TagChip tag={s.tag} label={s.label} />
                      </div>
                      <span className="shrink-0 text-[11px] tabular-nums text-muted">{pct(s.pct_cited)} cited</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </Collapsible>

        <Collapsible
          title="Pages"
          meta={
            <Link
              href={`/pages?category=${category}`}
              className="flex items-center gap-1 text-xs font-medium text-accent hover:underline"
            >
              View all pages <ArrowRight size={12} />
            </Link>
          }
        >
          {topPages.length === 0 ? (
            <EmptyState title="No pages read yet" />
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border bg-surface">
              {topPages.map((p) => (
                <div key={p.url} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <span className="truncate text-sm text-ink" title={p.url}>
                    {p.url.replace(/^https?:\/\//, "")}
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-muted">{p.n_sessions} sessions</span>
                </div>
              ))}
            </div>
          )}
        </Collapsible>

        <Collapsible
          title="Dashboards"
          meta={
            <button
              type="button"
              onClick={handlePin}
              disabled={pinning}
              className="flex items-center gap-1 text-xs font-medium text-accent hover:underline disabled:opacity-50"
            >
              <Pin size={12} />
              Pin this view
            </button>
          }
        >
          {pins.length === 0 ? (
            <EmptyState
              title="No saved dashboards yet"
              message="Pin this category's analytics view to come back to it quickly from anywhere."
            />
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border bg-surface">
              {pins.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <Link
                    href={`/analytics?category=${encodeURIComponent(p.category)}`}
                    className="truncate text-sm text-ink hover:text-accent hover:underline"
                  >
                    {p.label}
                  </Link>
                  <button
                    type="button"
                    onClick={() => handleUnpin(p.id)}
                    className="shrink-0 text-muted transition hover:text-warning"
                    aria-label="Remove pin"
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </Collapsible>
      </div>
    </div>
  );
}
