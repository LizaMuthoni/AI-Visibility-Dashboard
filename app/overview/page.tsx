import Link from "next/link";
import { ArrowRight } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import AssistantEntry from "@/components/AssistantEntry";
import StatTile from "@/components/StatTile";
import VisibilityBar from "@/components/VisibilityBar";
import TagChip from "@/components/TagChip";
import EmptyState from "@/components/EmptyState";
import Collapsible from "@/components/Collapsible";
import WelcomeBanner from "@/components/WelcomeBanner";
import DataFreshness from "@/components/DataFreshness";
import VisibilityRadar from "@/components/VisibilityRadar";
import InlineFixCard from "@/components/InlineFixCard";
import {
  getOverview,
  getVisibility,
  getVisibilityByVertical,
  getSources,
  getAgents,
} from "@/lib/metrics";
import { getVerticals, getFixes, getMetricsComputedAt, getEntities, getBrandOutcomeMetrics } from "@/lib/queries";
import { pct } from "@/lib/format";
import { currentGroup } from "@/lib/agentGroupServer";
import { getSession } from "@/lib/auth/session";
import { GROUP_LABELS } from "@/lib/agentGroup";

export default async function OverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const { category = "cloudinary" } = await searchParams;
  const group = await currentGroup();
  const signedIn = !!(await getSession());

  const overview = await getOverview(category, group);
  const visibility = await getVisibility(category, group);
  const byVertical = await getVisibilityByVertical(category, group);
  const verticals = await getVerticals(category);
  const sources = await getSources(category, group);
  const fixes = (await getFixes(category)).slice(0, 3);
  const runDate = await getMetricsComputedAt(category);
  const entities = await getEntities(category);
  const outcomes = await getBrandOutcomeMetrics(category, group).catch(() => null);
  const domainByName = new Map(entities.map((e) => [e.name, e.domains[0] ?? null]));

  if (!overview || overview.n_sessions === 0) {
    return (
      <div className="p-8">
        <EmptyState
          title={`No ${GROUP_LABELS[group].toLowerCase()} data for "${category}" yet`}
          message={`No sessions from ${GROUP_LABELS[group].toLowerCase()} have been ingested for this category. Use the group switch in the sidebar to view the other group, or run ingest + aggregate after a study.`}
        />
      </div>
    );
  }

  const legacyCount = group === "coding-agent" ? ((await getAgents(category)).find((a) => a.agent === "claude-code")?.count ?? 0) : 0;
  const legacyNote = legacyCount > 0 ? ` · includes ${legacyCount} legacy Claude Code subagent sessions` : "";
  const metaLine = `${GROUP_LABELS[group]} · ${overview.n_sessions} sessions · ${overview.n_questions} buyer questions · ${overview.n_sites_read} sites read${legacyNote}`;

  const verticalBySlug = new Map(verticals.map((v) => [v.slug, v]));
  const topEntities = visibility.slice(0, 14);
  const topSources = sources.slice(0, 8);

  const isTopOverall = visibility.length > 0 && visibility[0].entity_id === overview.brand_entity_id;
  const losingVerticals = byVertical
    .filter((v) => v.brand_rank !== null && v.brand_rank > 1)
    .map((v) => verticalBySlug.get(v.vertical)?.name ?? v.vertical);

  let headline: string;
  if (isTopOverall) {
    headline =
      losingVerticals.length > 0
        ? `Your overall visibility is strong, but you are losing ${losingVerticals.length} competition${
            losingVerticals.length === 1 ? "" : "s"
          }: ${losingVerticals.join(", ")}.`
        : `Your overall visibility is strong, and you're recommended first across every vertical tracked.`;
  } else {
    headline = `When developers ask coding agents which vendor to use, ${overview.brand_name} is recommended first in ${pct(
      overview.brand_first_pct
    )} of sessions.`;
  }

  return (
    <div className="p-8">
      <WelcomeBanner category={category} brand={overview.brand_name} signedIn={signedIn} />

      <div className="mt-6">
        <PageHeader
          compact
          title={`${overview.brand_name} · AI coding agent visibility`}
          meta={metaLine}
          right={
            <div className="flex items-center gap-3">
              <AssistantEntry category={category} returnPath={`/overview?category=${category}`} topic="the visibility overview" />
              <DataFreshness computedAt={runDate} />
            </div>
          }
        />
      </div>

      <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Brand recommended first"
          value={pct(overview.brand_first_pct)}
          accent
          caption="How often the brand is the position-1 vendor and framed as the recommendation across all sessions. This is a recommendation, not an install."
        />
        <StatTile
          label="Brand seen"
          value={pct(overview.brand_seen_pct)}
          caption="How often the brand is named anywhere in the answer, at any position."
        />
        <StatTile
          label="Reads outside your domain"
          value={pct(overview.pct_reads_not_brand)}
          caption="Share of every page an agent fetched that was not on a brand domain."
        />
        <StatTile
          label="Sites read"
          value={String(overview.n_sites_read)}
          caption="Distinct domains agents opened while researching an answer."
        />
      </div>

      <p className="mt-4 text-sm text-ink">{headline}</p>

      {outcomes && (
        <div className="mt-4 rounded-lg border border-border bg-surface p-4">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">What counts as success</h2>
          <dl className="mt-2 grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
            <div>
              <dt className="font-medium text-ink">Recommended first: {outcomes.recommendedFirst} of {outcomes.sessions} sessions</dt>
              <dd className="mt-0.5 text-muted">The agent's plan puts the brand in position 1 and recommends it.</dd>
            </div>
            <div>
              <dt className="font-medium text-ink">Install-ready: {outcomes.installReady} of {outcomes.sessions} sessions</dt>
              <dd className="mt-0.5 text-muted">The answer gives a concrete install snippet for the brand. The plan says how to install; nothing was installed.</dd>
            </div>
            <div>
              <dt className="font-medium text-ink">Installed / task completed: not measured</dt>
              <dd className="mt-0.5 text-muted">Studies run in plan mode, so no agent executed the plan. These need an agent that carries out the task.</dd>
            </div>
          </dl>
        </div>
      )}

      <div className="mt-8 space-y-4">
        <Collapsible
          title="Overall visibility"
          meta={<span className="text-xs text-muted">top {topEntities.length} of {visibility.length} entities</span>}
        >
          <p className="mb-3 text-xs text-muted">
            The dark bar is how often a vendor is the first name in the answer (recommended); the
            lighter bar behind it is how often it&apos;s mentioned at all.
          </p>
          {topEntities.length === 0 ? (
            <EmptyState title="No visibility data yet" message="Ingest sessions for this category to see rankings." />
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[5fr_7fr] lg:items-center">
              <div className="rounded-lg border border-border bg-surface p-3">
                <VisibilityRadar
                  rows={topEntities.map((e, i) => ({
                    entityId: e.entity_id,
                    name: e.name,
                    domain: domainByName.get(e.name),
                    rank: i + 1,
                    first: e.first_pct * 100,
                    seen: e.seen_pct * 100,
                    sov: e.sov_pct * 100,
                    isBrand: e.entity_id === overview.brand_entity_id,
                  }))}
                />
                <p className="mt-2 text-center text-[11px] text-caption">
                  Closer to the centre = named more often · bigger dot = recommended first more often
                </p>
              </div>
              <div className="rounded-lg border border-border bg-surface p-2">
                {topEntities.map((e, i) => (
                  <VisibilityBar
                    key={e.entity_id}
                    rank={i + 1}
                    name={e.name}
                    domain={domainByName.get(e.name)}
                    firstPct={e.first_pct}
                    seenPct={e.seen_pct}
                    sovPct={e.sov_pct}
                    highlight={e.entity_id === overview.brand_entity_id}
                    href={`/competitors/${e.entity_id}?category=${category}`}
                  />
                ))}
              </div>
            </div>
          )}
        </Collapsible>

        <Collapsible title="By vertical">
          {byVertical.length === 0 ? (
            <EmptyState title="No verticals ingested" />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {byVertical.map((v) => {
                const meta = verticalBySlug.get(v.vertical);
                const isTop = v.brand_rank === 1;
                const badgeStyle = isTop
                  ? "bg-positive/15 text-positive border-positive/30"
                  : v.brand_rank
                  ? "bg-warning/20 text-warning-ink border-warning/40"
                  : "bg-bg text-muted border-border";
                return (
                  <div key={v.vertical} className="flex flex-col rounded-lg border border-border bg-surface p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-ink">{meta?.name ?? v.vertical}</div>
                        {meta?.audience && <div className="text-xs text-muted">{meta.audience}</div>}
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium ${badgeStyle}`}
                      >
                        {v.label}
                      </span>
                    </div>
                    {meta?.headline_question && (
                      <p className="mt-2 text-xs italic leading-snug text-muted">
                        &ldquo;{meta.headline_question}&rdquo;
                      </p>
                    )}
                    <div className="mt-3 flex-1 space-y-0.5">
                      {v.entities.slice(0, 6).map((e) => (
                        <VisibilityBar
                          key={e.entity_id}
                          name={e.name}
                          firstPct={e.first_pct}
                          seenPct={e.seen_pct}
                          highlight={e.entity_id === overview.brand_entity_id}
                          compact
                        />
                      ))}
                    </div>
                    <div className="mt-2 text-[11px] text-muted">{v.n_sessions} sessions</div>
                  </div>
                );
              })}
            </div>
          )}
        </Collapsible>

        <Collapsible
          title="Top sources"
          meta={
            <Link
              href={`/sources?category=${category}`}
              className="flex items-center gap-1 text-xs font-medium text-accent hover:underline"
            >
              View all sources <ArrowRight size={12} />
            </Link>
          }
        >
          {topSources.length === 0 ? (
            <EmptyState title="No sources read yet" />
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border bg-surface">
              {topSources.map((s) => (
                <div key={s.domain} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-sm text-ink">{s.domain}</span>
                    <TagChip tag={s.tag} label={s.label} />
                  </div>
                  <span className="shrink-0 text-xs tabular-nums text-muted">
                    {pct(s.pct_sessions)} of sessions
                  </span>
                </div>
              ))}
            </div>
          )}
        </Collapsible>

        <Collapsible
          title="Where we would start"
          meta={
            <Link
              href={`/fixes?category=${category}`}
              className="flex items-center gap-1 text-xs font-medium text-accent hover:underline"
            >
              View fix list <ArrowRight size={12} />
            </Link>
          }
        >
          {fixes.length === 0 ? (
            <EmptyState
              title="Fix list not generated yet"
              message="Once enough sessions have been analyzed, prioritized fixes will show up here."
            />
          ) : (
            <div className="space-y-2">
              {fixes.map((f) => (
                <InlineFixCard key={f.id} fix={f} brand={overview.brand_name} category={category} />
              ))}
            </div>
          )}
        </Collapsible>
      </div>
    </div>
  );
}
