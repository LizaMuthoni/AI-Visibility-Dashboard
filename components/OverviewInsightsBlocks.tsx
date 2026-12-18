import { ResultSplit, AgentScorecard, WhyNotPicked, type ScoreRow } from "@/components/OverviewSections";
import type { OverviewInsights } from "@/lib/overviewInsights";
import type { getPlatformActions } from "@/lib/queries";
import PlatformActions from "@/components/PlatformActions";
import { CODING_AGENT_REGISTRY, AGENT_REGISTRY, type AgentTier } from "@/lib/agents";

type PendingInsights = Promise<OverviewInsights | null>;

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

export async function ScoreboardInsights({ pending, group, accentColor, noun }: { pending: PendingInsights; group: AgentTier; accentColor: string; noun: string }) {
  const insights = await pending;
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

export async function DiagnosisInsights({ category, pending, brand }: { category: string; pending: PendingInsights; brand: string }) {
  const insights = await pending;
  // SC-11: no empty "not available yet" box; the section shows only what has data.
  if (!insights) return null;
  return <WhyNotPicked insights={insights} brand={brand} category={category} />;
}

export async function PlatformInsights({ category, pending, brand }: { category: string; pending: ReturnType<typeof getPlatformActions>; brand: string }) {
  const platforms = await pending;
  return <PlatformActions platforms={platforms} brand={brand} moreHref={`/sources?category=${category}`} />;
}

export function InsightsSkeleton({ label }: { label: string }) {
  return (
    <div className="animate-pulse rounded-lg border border-border bg-surface p-6 text-sm text-muted" aria-busy="true">
      {label}
    </div>
  );
}
