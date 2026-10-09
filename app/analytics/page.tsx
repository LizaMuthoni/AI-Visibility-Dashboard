import Link from "next/link";
import { ArrowRight, Globe2, MapPin, Quote, Radar } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import Collapsible from "@/components/Collapsible";
import EmptyState from "@/components/EmptyState";
import StatTile from "@/components/StatTile";
import VisibilityBar from "@/components/VisibilityBar";
import TagChip from "@/components/TagChip";
import {
  getOverview,
  getVisibility,
  getAgents,
  getSources,
  getPages,
} from "@/lib/metrics";
import { pct } from "@/lib/format";

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const { category = "cloudinary" } = await searchParams;

  const overview = await getOverview(category);
  const visibility = await getVisibility(category);
  const agents = await getAgents(category);
  const sources = await getSources(category);
  const pages = await getPages(category);

  if (!overview) {
    return (
      <div className="p-8">
        <EmptyState
          title={`No data for "${category}" yet`}
          message="Run ingest + aggregate for this category to populate analytics."
        />
      </div>
    );
  }

  const topVisibility = visibility.slice(0, 6);
  const topCitations = [...sources].sort((a, b) => b.pct_cited - a.pct_cited).slice(0, 6);
  const topPages = pages.slice(0, 6);
  const totalAgentRuns = agents.reduce((sum, a) => sum + a.count, 0);

  return (
    <div className="p-8">
      <PageHeader
        title="Analytics"
        meta={`${overview.brand_name} · answer engine insights across ${overview.n_sessions} sessions`}
      />

      <div className="mt-6 space-y-4">
        <Collapsible
          title="Answer engine insights"
          defaultOpen
          meta={<span className="text-xs text-muted">Visibility · Platforms · Region · Citation</span>}
        >
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-lg border border-border bg-bg p-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
                <Radar className="h-3.5 w-3.5" />
                Visibility
              </div>
              <p className="mt-1 text-xs text-muted">
                How often each vendor is recommended (dark) vs. just mentioned (light) across sessions.
              </p>
              {topVisibility.length === 0 ? (
                <EmptyState title="No visibility data yet" />
              ) : (
                <div className="mt-3 rounded-lg border border-border bg-surface p-2">
                  {topVisibility.map((e, i) => (
                    <VisibilityBar
                      key={e.entity_id}
                      rank={i + 1}
                      name={e.name}
                      firstPct={e.first_pct}
                      seenPct={e.seen_pct}
                      sovPct={e.sov_pct}
                      highlight={e.entity_id === overview.brand_entity_id}
                      href={`/competitors/${e.entity_id}?category=${category}`}
                    />
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-lg border border-border bg-bg p-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
                <Globe2 className="h-3.5 w-3.5" />
                Platforms
              </div>
              <p className="mt-1 text-xs text-muted">
                Which coding agent ran each session, by share of total.
              </p>
              {agents.length === 0 ? (
                <EmptyState title="No agent data yet" />
              ) : (
                <div className="mt-3 space-y-2">
                  {agents.map((a) => (
                    <div key={a.agent}>
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-ink">{a.agent}</span>
                        <span className="tabular-nums text-muted">
                          {a.count} · {pct(totalAgentRuns ? a.count / totalAgentRuns : 0)}
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-border">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{ width: `${totalAgentRuns ? (a.count / totalAgentRuns) * 100 : 0}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-lg border border-border bg-bg p-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
                <MapPin className="h-3.5 w-3.5" />
                Region
              </div>
              <p className="mt-1 text-xs text-muted">Visibility broken down by buyer region.</p>
              <div className="mt-3">
                <EmptyState
                  title="Region tracking isn't available yet"
                  message="Sessions aren't tagged with a buyer region today, so this view has nothing honest to show."
                />
              </div>
            </div>

            <div className="rounded-lg border border-border bg-bg p-4">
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

        <Collapsible title="Dashboards">
          <EmptyState
            title="No saved dashboards yet"
            message="Save a view of Analytics or Overview as a dashboard to pin it here - coming soon."
          />
        </Collapsible>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
    </div>
  );
}
