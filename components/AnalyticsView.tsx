"use client";

import { considered } from "@/lib/outcomes";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Radar, Pin, X, Wrench, Layers } from "lucide-react";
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
import TrendChart from "./TrendChart";
import VerticalRadar, { type VerticalRadarPoint } from "./VerticalRadar";
import { Skeleton, SkeletonLines } from "./Skeleton";
import type { OverviewMetrics, EntityVisibility, AgentMetrics, SourceDomainMetrics, PageMetrics, VisibilityByVertical } from "@/lib/metrics";
import type { VerticalRow } from "@/lib/queries";
import { getAgentInfo, type AgentTier } from "@/lib/agents";
import { GROUP_LABELS } from "@/lib/agentGroup";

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
  group?: AgentTier;
  canSeeTrend?: boolean;
  overview: OverviewMetrics | null;
  visibility: EntityVisibility[];
  agents: AgentMetrics[];
  sources: SourceDomainMetrics[];
  pages: PageMetrics[];
  byVertical: VisibilityByVertical[];
  verticals: VerticalRow[];
}

interface FixSummary {
  total: number;
  byStatus: { open: number; in_progress: number; done: number; ignored: number };
  byRoute: { agent: number; own_llm: number; activation: number; none: number };
  byChangeState: { none: number; handoff_sent: number; draft_returned: number; implemented: number };
  stalledInProgress: number;
  oldestOpenDays: number;
  retestFunnel: { pending: number; improved: number; no_change: number; regressed: number };
  workflow: {
    initiated: number;
    sampleExcluded: number;
    reached: Record<"started" | "handoff_sent" | "draft_returned" | "implemented" | "retested", number>;
    implementedShare: number | null;
    retestedShare: number | null;
    avgDays: { toHandoff: number | null; toDraft: number | null; toImplemented: number | null; toRetest: number | null };
    stalled: { stage: string; count: number; oldestDays: number }[];
  } | null;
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
  const [fixSummary, setFixSummary] = useState<FixSummary | null>(null);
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
      fetch(`/api/fixes/summary?category=${encodeURIComponent(category)}`).then((res) => res.json()),
    ])
      .then(([analyticsJson, historyJson, fixJson]) => {
        setData(analyticsJson);
        setSnapshots(historyJson?.snapshots ?? []);
        setFixSummary(fixJson?.ok ? fixJson : null);
      })
      .catch(() => {
        setData(null);
        setSnapshots([]);
        setFixSummary(null);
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

  const { overview, visibility, agents, pages, byVertical, verticals } = data;
  const group: AgentTier = data.group ?? "coding-agent";
  const groupLabel = GROUP_LABELS[group];
  const noun = group === "coding-agent" ? "coding agent" : "AI model";
  const canSeeTrend = data.canSeeTrend !== false;
  const topVisibility = visibility.slice(0, 6);
  const visibilityChartData = topVisibility.map((e) => ({
    name: e.name.length > 14 ? `${e.name.slice(0, 13)}…` : e.name,
    Installed: Math.round(e.first_pct * 100),
    Considered: Math.round(considered(e.seen_pct, e.first_pct) * 100),
    isBrand: e.entity_id === overview.brand_entity_id,
  }));
  const agentChartData = agents.map((a) => ({ name: getAgentInfo(a.agent).label, value: a.count }));
  const topPages = pages.slice(0, 6);

  const labelBySlug = new Map(verticals.map((v) => [v.slug, v.name]));
  const verticalRadarData: VerticalRadarPoint[] = byVertical
    .filter((v) => v.n_sessions > 0 && v.entities.length > 0)
    .map((v) => {
      const brandEntity = v.entities.find((e) => e.role === "brand");
      const topEntity = v.entities[0];
      const label = labelBySlug.get(v.vertical) ?? v.vertical;
      const brandLeads = brandEntity?.entity_id === topEntity.entity_id;
      return {
        id: v.vertical,
        name: label,
        short: label.length > 14 ? `${label.slice(0, 13)}…` : label,
        you: Math.round((brandEntity?.first_pct ?? 0) * 100),
        rival: brandLeads ? 0 : Math.round(topEntity.first_pct * 100),
        brand: overview.brand_name,
        rivalName: brandLeads ? overview.brand_name : topEntity.name,
      };
    });

  const fixDonutData = fixSummary
    ? [
        { name: "Open", value: fixSummary.byStatus.open, color: "var(--k-accent)" },
        { name: "In progress", value: fixSummary.byStatus.in_progress, color: "var(--k-warning)" },
        { name: "Done", value: fixSummary.byStatus.done, color: "var(--k-positive)" },
        { name: "Ignored", value: fixSummary.byStatus.ignored, color: "var(--k-chart-seen)" },
      ].filter((d) => d.value > 0)
    : [];

  return (
    <div>
      <p className="mb-3 text-xs text-muted">
        Showing <span className="font-medium text-ink">{groupLabel}</span> only. Use the switch in the sidebar to change group.
      </p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Brand installed"
          value={pct(overview.brand_first_pct)}
          accent
          caption="How often the agent installs the brand across the sessions shown."
        />
        <StatTile
          label="Brand considered"
          value={pct(considered(overview.brand_seen_pct, overview.brand_first_pct))}
          caption="How often the brand appears in the answer but something else is installed."
        />
        <StatTile
          label="Sessions analyzed"
          value={String(overview.n_sessions)}
          caption="Total developer-prompt sessions replayed for this category."
        />
        <StatTile
          label="Sites read"
          value={String(overview.n_sites_read)}
          caption="Distinct domains agents opened while researching an answer."
        />
      </div>

      <div className="mt-6 space-y-4">
        <div id="answer-engine-insights">
          <Collapsible
            title="Answer engine insights"
            defaultOpen
            meta={<span className="text-xs text-muted">Visibility by vendor</span>}
          >
            <div className="rounded-lg border border-border bg-bg p-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
                <Radar className="h-3.5 w-3.5" />
                Visibility
              </div>
              <p className="mt-1 text-xs text-muted">
                How often each vendor is installed vs. considered across sessions.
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
                      <Bar dataKey="Considered" fill="var(--k-chart-seen)" radius={[0, 4, 4, 0]} />
                      <Bar dataKey="Installed" fill="var(--k-accent)" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </Collapsible>
        </div>

        <div id="agent-analytics">
          <Collapsible
            title="Agent analytics"
            defaultOpen
            meta={<span className="text-xs text-muted">Which {noun} ran each session</span>}
          >
            {agentChartData.length === 0 ? (
              <EmptyState title="No agent data yet" />
            ) : (
              <div className="flex h-64 items-center rounded-lg border border-border bg-surface p-2">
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
          </Collapsible>
        </div>

        <div id="visibility-trends">
          <Collapsible
            title="Visibility trends"
            defaultOpen
            meta={<span className="text-xs text-muted">All agents combined · {snapshots.length} data point{snapshots.length === 1 ? "" : "s"}</span>}
          >
            {!canSeeTrend ? (
              <EmptyState
                title="Trend not available for your agents"
                message="History is recorded across every coding agent and AI model together, so it is only shown to accounts with access to both."
              />
            ) : snapshots.length < 2 ? (
              <EmptyState
                title="Not enough history yet"
                message="Each ingest + aggregate run adds one data point here - check back after the next run to see a trend."
              />
            ) : (
              <TrendChart
                points={snapshots.map((s) => ({ date: s.computed_at, firstPct: s.brand_first_pct, seenPct: considered(s.brand_seen_pct, s.brand_first_pct) }))}
              />
            )}
          </Collapsible>
        </div>

        <div id="pages-analytics">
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
        </div>

        <div id="vertical-breakdown">
          <Collapsible
            title="Vertical breakdown"
            meta={
              <Link
                href={`/competitors?category=${category}`}
                className="flex items-center gap-1 text-xs font-medium text-accent hover:underline"
              >
                Full heatmap <ArrowRight size={12} />
              </Link>
            }
          >
            <p className="mb-2 flex items-center gap-1.5 text-xs text-muted">
              <Layers className="h-3.5 w-3.5" />
              Brand's installed rate vs. the current leader, per vertical/use case.
            </p>
            {verticalRadarData.length === 0 ? (
              <EmptyState title="No vertical data yet" />
            ) : (
              <div className="rounded-lg border border-border bg-surface p-3">
                <VerticalRadar verts={verticalRadarData} />
                <div className="flex flex-wrap items-center justify-center gap-4 text-[11px] text-caption">
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: "var(--k-accent)" }} />
                    {overview.brand_name}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full border border-dashed" style={{ borderColor: "var(--k-rival)" }} />
                    Strongest rival
                  </span>
                </div>
              </div>
            )}
          </Collapsible>
        </div>

        <div id="fix-progress">
          <Collapsible
            title="Fix progress"
            meta={
              <Link
                href={`/fixes?category=${category}`}
                className="flex items-center gap-1 text-xs font-medium text-accent hover:underline"
              >
                View fix list <ArrowRight size={12} />
              </Link>
            }
          >
            <p className="mb-2 flex items-center gap-1.5 text-xs text-muted">
              <Wrench className="h-3.5 w-3.5" />
              How many prioritized fixes are open, in progress, done, or ignored.
            </p>
            {!fixSummary || fixSummary.total === 0 ? (
              <EmptyState title="No fixes generated yet" />
            ) : (
              <div className="flex h-48 items-center rounded-lg border border-border bg-surface p-2">
                <ResponsiveContainer width="50%" height="100%">
                  <PieChart>
                    <Pie data={fixDonutData} dataKey="value" nameKey="name" innerRadius="50%" outerRadius="85%" paddingAngle={2}>
                      {fixDonutData.map((d) => (
                        <Cell key={d.name} fill={d.color} />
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
                <div className="shrink-0 space-y-1.5 text-xs">
                  {fixDonutData.map((d) => (
                    <div key={d.name} className="flex items-center gap-1.5">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: d.color }} />
                      <span className="text-ink">{d.name}</span>
                      <span className="text-muted">{d.value}</span>
                    </div>
                  ))}
                  <div className="pt-1 text-muted">{fixSummary.total} total</div>
                </div>
              </div>
            )}
            {fixSummary && fixSummary.total > 0 && (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-border bg-surface p-3">
                  <div className="text-[11px] font-medium uppercase tracking-wide text-muted">Execution route</div>
                  <ul className="mt-1.5 space-y-0.5 text-xs text-ink">
                    <li>Agent draft: {fixSummary.byRoute.agent}</li>
                    <li>Own LLM: {fixSummary.byRoute.own_llm}</li>
                    <li>Activation team: {fixSummary.byRoute.activation}</li>
                    <li className="text-muted">Not chosen yet: {fixSummary.byRoute.none}</li>
                  </ul>
                </div>
                <div className="rounded-lg border border-border bg-surface p-3">
                  <div className="text-[11px] font-medium uppercase tracking-wide text-muted">Change state</div>
                  <ul className="mt-1.5 space-y-0.5 text-xs text-ink">
                    <li>Handoff sent: {fixSummary.byChangeState.handoff_sent}</li>
                    <li>Draft returned: {fixSummary.byChangeState.draft_returned}</li>
                    <li>Implemented: {fixSummary.byChangeState.implemented}</li>
                    <li className="text-muted">No change yet: {fixSummary.byChangeState.none}</li>
                  </ul>
                  {fixSummary.stalledInProgress > 0 && (
                    <p className="mt-1.5 text-[11px] text-warning">{fixSummary.stalledInProgress} in progress &gt;14 days</p>
                  )}
                </div>
                <div className="rounded-lg border border-border bg-surface p-3">
                  <div className="text-[11px] font-medium uppercase tracking-wide text-muted">Retest results</div>
                  <ul className="mt-1.5 space-y-0.5 text-xs text-ink">
                    <li>Improved: {fixSummary.retestFunnel.improved}</li>
                    <li>No change: {fixSummary.retestFunnel.no_change}</li>
                    <li>Regressed: {fixSummary.retestFunnel.regressed}</li>
                    <li className="text-muted">Pending: {fixSummary.retestFunnel.pending}</li>
                  </ul>
                  <p className="mt-1.5 text-[11px] text-muted">
                    {fixSummary.byChangeState.implemented > 0
                      ? `${Math.round(
                          ((fixSummary.retestFunnel.improved + fixSummary.retestFunnel.no_change + fixSummary.retestFunnel.regressed) /
                            fixSummary.byChangeState.implemented) *
                            100
                        )}% of implemented changes retested`
                      : "No implemented changes to retest yet"}
                  </p>
                </div>
              </div>
            )}
            {fixSummary && fixSummary.total > 0 && fixSummary.workflow && (
              <div className="mt-3 rounded-lg border border-border bg-surface p-3">
                <div className="text-[11px] font-medium uppercase tracking-wide text-muted">Workflow</div>
                {fixSummary.workflow.initiated === 0 ? (
                  <p className="mt-1.5 text-xs text-muted">
                    No fixes have been started yet.
                    {fixSummary.workflow.sampleExcluded > 0 && ` ${fixSummary.workflow.sampleExcluded} sample walkthrough fix excluded from these numbers.`}
                  </p>
                ) : (
                  <div className="mt-1.5 grid grid-cols-1 gap-3 text-xs text-ink sm:grid-cols-3">
                    <div>
                      <p>{fixSummary.workflow.initiated} fixes started</p>
                      <p>{fixSummary.workflow.reached.implemented} reached an implemented change ({Math.round((fixSummary.workflow.implementedShare ?? 0) * 100)}%)</p>
                      <p>{fixSummary.workflow.reached.retested} retested ({Math.round((fixSummary.workflow.retestedShare ?? 0) * 100)}%)</p>
                    </div>
                    <div className="text-muted">
                      <p>Avg days to handoff: {fixSummary.workflow.avgDays.toHandoff ?? "-"}</p>
                      <p>Handoff to draft: {fixSummary.workflow.avgDays.toDraft ?? "-"}</p>
                      <p>Draft to implemented: {fixSummary.workflow.avgDays.toImplemented ?? "-"}</p>
                      <p>Implemented to retest: {fixSummary.workflow.avgDays.toRetest ?? "-"}</p>
                    </div>
                    <div>
                      <p className="text-muted">Where work waits</p>
                      {fixSummary.workflow.stalled.map((s) => (
                        <p key={s.stage}>
                          {s.count} at {s.stage.replace("_", " ")} (oldest {s.oldestDays}d)
                        </p>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </Collapsible>
        </div>

        <div id="dashboards-analytics">
          <Collapsible
            title="Dashboards"
            meta={
              <span
                role="button"
                tabIndex={0}
                aria-disabled={pinning}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!pinning) handlePin();
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!pinning) handlePin();
                  }
                }}
                className="flex cursor-pointer items-center gap-1 text-xs font-medium text-accent hover:underline disabled:opacity-50"
              >
                <Pin size={12} />
                Pin this view
              </span>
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
    </div>
  );
}
