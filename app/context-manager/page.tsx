import { DEFAULT_CATEGORY } from "@/lib/defaultCategory";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import EmptyState, { NO_STUDY_YET_MESSAGE, NO_STUDY_ACTION } from "@/components/EmptyState";
import ContextManagerHarness from "@/components/ContextManagerHarness";
import StackProfilesView, { type ProfileInfo } from "@/components/StackProfilesView";
import { getCategory } from "@/lib/queries";
import { getStackProfiles } from "@/lib/metrics";
import { getSession, resolveAllowedAgents } from "@/lib/auth/session";
import { activeProfiles, describeProfile } from "@/lib/stackProfiles";
import { CODING_AGENT_REGISTRY, getAgentInfo } from "@/lib/agents";
import { comparisonsFor, hasClientComparison } from "@/lib/contextComparison";

// Two views: Stack profiles (CM-07, the default) shows how coding agents'
// recommendations change with the buyer's tech stack; Ask is the earlier
// chat over this category's data, kept until its place is decided (CM-09).
export default async function ContextManagerPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; ask?: string; view?: string; compare?: string; cloud?: string }>;
}) {
  const { category = DEFAULT_CATEGORY, ask, view, compare, cloud } = await searchParams;
  const showAsk = view === "ask" || Boolean(ask);
  const [categoryRow, session] = await Promise.all([getCategory(category), getSession()]);
  const allowedAgentIds = session ? resolveAllowedAgents(session) : [];

  const tabs = [
    { id: "profiles", label: "Stack profiles", href: `/context-manager?category=${category}`, active: !showAsk },
    { id: "ask", label: "Ask the data", href: `/context-manager?category=${category}&view=ask`, active: showAsk },
  ];

  return (
    <div className={showAsk ? "flex h-full min-h-0 flex-col p-8" : "p-4 sm:p-8"}>
      <PageHeader
        compact={showAsk}
        title="Context Manager"
        meta={
          showAsk
            ? "Ask questions about this category's AI-agent install data - answers are grounded in the actual sessions ingested below."
            : "What coding agents install when they choose for themselves, and how that changes with the tech stack of the company asking."
        }
      />

      <nav className="mb-4 flex gap-1 border-b border-border" aria-label="Context Manager views">
        {tabs.map((t) => (
          <Link
            key={t.id}
            href={t.href}
            aria-current={t.active ? "page" : undefined}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${t.active ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink"}`}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {!categoryRow ? (
        <EmptyState title="No data yet" message={NO_STUDY_YET_MESSAGE} action={NO_STUDY_ACTION} />
      ) : showAsk ? (
        <div className="min-h-0 flex-1">
          <ContextManagerHarness category={category} brand={categoryRow.brand} allowedAgentIds={allowedAgentIds} initialPrompt={ask?.slice(0, 500)} />
        </div>
      ) : (
        <ProfilesSection
          category={category}
          allowedAgentIds={allowedAgentIds}
          isStaff={session?.role === "admin" || session?.role === "team"}
          initialView={compare === "cloud" ? "cloud" : undefined}
          highlightId={compare === "cloud" ? cloud : undefined}
        />
      )}
    </div>
  );
}

async function ProfilesSection({
  category,
  allowedAgentIds,
  isStaff,
  initialView,
  highlightId,
}: {
  category: string;
  allowedAgentIds: string[];
  isStaff: boolean;
  initialView?: "cloud";
  highlightId?: string;
}) {
  const metrics = await getStackProfiles(category);
  if (!metrics) {
    return (
      <EmptyState
        title="Stack profiles not computed yet"
        message={isStaff ? `Run npm run aggregate -- --category ${category} to compute them.` : "Results appear here once our team has run your questions under each profile."}
      />
    );
  }

  const profiles: ProfileInfo[] = activeProfiles(category).map((p) => ({
    id: p.id,
    name: p.name,
    why_common: p.why_common,
    origin: p.origin,
    os_keys: p.os,
    cloud_keys: p.cloud,
    tool_keys: p.tools,
    language_key: p.language,
    size_key: p.size,
    framework_key: p.framework,
    ...describeProfile(p),
  }));
  const allowed = new Set(allowedAgentIds);
  // SC-14: every coding agent the viewer has gets its own column, even before it has
  // run ("Not run"), so the page never looks like one agent. Agents with data but
  // outside the registry (earlier runners) follow.
  const visibleAgents = [
    ...CODING_AGENT_REGISTRY.map((a) => a.id),
    ...metrics.agents.filter((a) => !CODING_AGENT_REGISTRY.some((r) => r.id === a)),
  ].filter((a) => allowed.has(a));
  const agentLabels = Object.fromEntries(visibleAgents.map((a) => [a, getAgentInfo(a).label]));

  return (
    <StackProfilesView
      metrics={metrics}
      profiles={profiles}
      agentLabels={agentLabels}
      visibleAgents={visibleAgents}
      showPooled={metrics.agents.every((a) => allowed.has(a))}
      isStaff={isStaff}
      category={category}
      initialView={initialView ?? (hasClientComparison(category) ? comparisonsFor(category)[0] : undefined)}
      comparisons={[...new Set([...(initialView ? [initialView] : []), ...comparisonsFor(category)])]}
      highlightId={highlightId}
    />
  );
}
