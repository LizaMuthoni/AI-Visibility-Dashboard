import { cache } from "react";
import EmptyState from "@/components/EmptyState";
import { ResultSplit, AgentScorecard, WhyNotPicked, type ScoreRow } from "@/components/OverviewSections";
import { getOverviewInsights } from "@/lib/overviewInsights";
import { getPlatformActions } from "@/lib/queries";
import PlatformActions from "@/components/PlatformActions";
import { CODING_AGENT_REGISTRY, AGENT_REGISTRY, type AgentTier } from "@/lib/agents";

// Both blocks below read the same numbers; caching means one fetch per request.
const loadInsights = cache((category: string, group: AgentTier) => getOverviewInsights(category, group).catch(() => null));

function scoreRows(group: AgentTier, perAgent: { agent: string; sessions: number; first: number; seen: number }[]): ScoreRow[] {
  const byId = new Map(perAgent.map((a) => [a.agent, a]));
  if (group === "coding-agent") {
    const rows: ScoreRow[] = CODING_AGENT_REGISTRY.map((a) => {
      const s = byId.get(a.id);
      return { id: a.id, label: a.label, vendor: a.vendor, sessions: s?.sessions ?? 0, first: s?.first ?? 0, seen: s?.seen ?? 0 };
    });
    const legacy = byId.get("claude-code");
    if (legacy) rows.push({ id: "claude-code", label: "Claude Code subagent (earlier runs)", vendor: "Anthropic", sessions: legacy.sessions, first: legacy.first, seen: legacy.seen });
    return rows;
  }
  return AGENT_REGISTRY.filter((a) => byId.has(a.id)).map((a) => {
    const s = byId.get(a.id)!;
    return { id: a.id, label: a.label, vendor: a.vendor, sessions: s.sessions, first: s.first, seen: s.seen };
  });
}

export async function ScoreboardInsights({ category, group, accentColor, noun }: { category: string; group: AgentTier; accentColor: string; noun: string }) {
  const insights = await loadInsights(category, group);
  if (!insights) return null;
  const rows = scoreRows(group, insights.perAgent);
  return (
    <>
      <div className="rounded-lg border border-border bg-surface p-4">
        <ResultSplit first={insights.first} behind={insights.namedBehind} none={insights.notNamed} accentColor={accentColor} />
      </div>
      {rows.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-semibold text-ink">{group === "coding-agent" ? "By coding agent" : "By AI model"}</h3>
          <AgentScorecard rows={rows} noun={noun} />
        </div>
      )}
    </>
  );
}

export async function DiagnosisInsights({ category, group, brand }: { category: string; group: AgentTier; brand: string }) {
  const insights = await loadInsights(category, group);
  if (!insights) return <EmptyState title="Diagnosis not available yet" message="This needs session-level data for this group." />;
  return <WhyNotPicked insights={insights} brand={brand} category={category} />;
}

export async function PlatformInsights({ category, group, brand }: { category: string; group: AgentTier; brand: string }) {
  const platforms = await getPlatformActions(category, group, 3).catch(() => []);
  return <PlatformActions platforms={platforms} brand={brand} moreHref={`/sources?category=${category}`} />;
}

export function InsightsSkeleton({ label }: { label: string }) {
  return (
    <div className="animate-pulse rounded-lg border border-border bg-surface p-6 text-sm text-muted" aria-busy="true">
      {label}
    </div>
  );
}
