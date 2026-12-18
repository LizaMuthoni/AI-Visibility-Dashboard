import { Suspense } from "react";
import { DEFAULT_CATEGORY } from "@/lib/defaultCategory";
import PageHeader from "@/components/PageHeader";
import SourcesPagesTabs from "@/components/SourcesPagesTabs";
import AssistantEntry from "@/components/AssistantEntry";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import FilterChips from "@/components/FilterChips";
import TagChip, { TAG_LABELS, compareTags } from "@/components/TagChip";
import EmptyState from "@/components/EmptyState";
import Collapsible from "@/components/Collapsible";
import SourcesTagChart from "@/components/SourcesTagChart";
import InlineFixCard from "@/components/InlineFixCard";
import RegistryCoverage from "@/components/RegistryCoverage";
import { TableContainer, THead, TBody, TR, TH, TD } from "@/components/Table";
import { getSourcesPageMetrics, type SourceDomainMetrics } from "@/lib/metrics";
import { getFixes, getPlatformActions } from "@/lib/queries";
import PlatformActions from "@/components/PlatformActions";
import { pickRelevantFixes } from "@/lib/fixMatching";
import { pct } from "@/lib/format";
import { currentGroup } from "@/lib/agentGroupServer";

function SourcesTable({ sources }: { sources: SourceDomainMetrics[] }) {
  return (
    <TableContainer>
      <THead>
        <TR>
          <TH className="w-40">Domain</TH>
          <TH>% of sessions</TH>
          <TH className="text-right">n pages</TH>
          <TH className="text-right">% cited</TH>
          <TH className="w-56">Top pages</TH>
          <TH className="w-24">Entity</TH>
        </TR>
      </THead>
      <TBody>
        {sources.map((s) => (
          <TR key={s.domain}>
            <TD className="text-sm font-medium">{s.domain}</TD>
            <TD>
              <div className="flex items-center gap-2">
                <div className="h-2 w-24 shrink-0 overflow-hidden rounded-sm" style={{ backgroundColor: "var(--k-bg)" }}>
                  <div
                    className="h-full rounded-sm"
                    style={{
                      width: `${Math.max(s.pct_sessions * 100, s.pct_sessions > 0 ? 3 : 0)}%`,
                      backgroundColor: s.tag === "yours" ? "var(--k-accent)" : "var(--k-chart-neutral)",
                    }}
                  />
                </div>
                <span className="text-xs tabular-nums text-muted">{pct(s.pct_sessions)}</span>
              </div>
            </TD>
            <TD className="text-right tabular-nums">{s.n_pages}</TD>
            <TD className="text-right tabular-nums">{pct(s.pct_cited)}</TD>
            <TD className="max-w-[224px]">
              <div className="space-y-0.5">
                {s.top_pages.slice(0, 3).map((p, i) => (
                  <div key={i} className="max-w-[210px] truncate font-mono text-[11px] text-muted" title={p.path}>
                    {p.path}
                  </div>
                ))}
              </div>
            </TD>
            <TD className="max-w-[96px] truncate text-xs text-muted">{s.entity_name ?? "-"}</TD>
          </TR>
        ))}
      </TBody>
    </TableContainer>
  );
}

async function SiteActions({ pending, brand }: {
  pending: ReturnType<typeof getPlatformActions>;
  brand: string;
}) {
  return <PlatformActions platforms={await pending} brand={brand} title="What to fix on these sites" />;
}

export default async function SourcesPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; tag?: string }>;
}) {
  const { category = DEFAULT_CATEGORY, tag } = await searchParams;
  const group = await currentGroup();

  // Display the source metrics while the per-session recommendations finish.
  const platforms = getPlatformActions(category, group).catch(() => []);
  const [{ overview, allSources, allSearches, tagSummary, registryCoverage }, fixes] = await Promise.all([
    getSourcesPageMetrics(category, group),
    getFixes(category),
  ]);
  const searches = allSearches.slice(0, 25);
  const relevantFixes = pickRelevantFixes(fixes, ["source", "citation", "domain", "cite", "backlink", "mention"]);

  const tags = [...new Set(allSources.map((s) => s.tag))].sort(compareTags);
  const sources = tag ? allSources.filter((s) => s.tag === tag) : allSources;

  const chipItems = [
    { label: "All tags", href: `/sources?category=${category}`, active: !tag },
    ...tags.map((t) => ({
      label: TAG_LABELS[t] ?? t,
      href: `/sources?category=${category}&tag=${t}`,
      active: tag === t,
    })),
  ];

  const tagCounts = tags.map((t) => ({ tag: t, count: allSources.filter((s) => s.tag === t).length }));

  return (
    <div className="p-8">
      <SourcesPagesTabs current="/sources" category={category} />
      <PageHeader
        title="Sources"
        meta={
          overview
            ? `${allSources.length} sites were read across ${overview.n_sessions} sessions.`
            : undefined
        }
        right={<AssistantEntry category={category} returnPath={`/sources?category=${category}`} topic="the sources agents read" />}
      />

      <Suspense fallback={<p role="status" className="mb-6 text-sm text-muted">Loading site recommendations…</p>}>
        <SiteActions pending={platforms} brand={overview?.brand_name ?? category} />
      </Suspense>

      {allSources.length === 0 ? (
        <EmptyState title="No sources match this filter" />
      ) : (
        <>
          {!tag && tagCounts.length > 0 && (
            <div className="mb-6 rounded-lg border border-border bg-surface p-4">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Source mix</div>
              <SourcesTagChart data={tagCounts} />
            </div>
          )}

          {tagSummary.length > 0 && (
            <div className="mb-4 flex flex-wrap gap-x-6 gap-y-2">
              {tagSummary.map((t) => (
                <div key={t.tag} className="flex items-center gap-2 text-xs text-muted">
                  <TagChip tag={t.tag} />
                  <span>
                    surfaces in <span className="font-medium text-ink">{pct(t.pct_sessions)}</span> of sessions
                  </span>
                </div>
              ))}
            </div>
          )}

          <FilterChips items={chipItems} />

          {tag ? (
            <SourcesTable sources={sources} />
          ) : (
            <div className="space-y-3">
              {tags.map((t) => {
                const group = allSources.filter((s) => s.tag === t);
                return (
                  <Collapsible
                    key={t}
                    title={TAG_LABELS[t] ?? t}
                    defaultOpen={t === "yours" || t === "rival"}
                    meta={<span className="text-xs text-muted">{group.length} domain{group.length === 1 ? "" : "s"}</span>}
                  >
                    <SourcesTable sources={group} />
                  </Collapsible>
                );
              })}
            </div>
          )}
        </>
      )}

      <RegistryCoverage coverage={registryCoverage} brand={overview?.brand_name ?? category} />

      {relevantFixes.length > 0 && (
        <Collapsible
          title="Relevant fixes"
          meta={
            <Link
              href={`/fixes?category=${category}`}
              className="flex items-center gap-1 text-xs font-medium text-accent hover:underline"
            >
              View fix list <ArrowRight size={12} />
            </Link>
          }
        >
          <div className="space-y-2">
            {relevantFixes.map((f) => (
              <InlineFixCard key={f.id} fix={f} brand={overview?.brand_name ?? category} category={category} />
            ))}
          </div>
        </Collapsible>
      )}

      <Collapsible title="Searches agents ran" defaultOpen meta={<span className="text-xs text-muted">{searches.length} queries</span>}>
        {searches.length === 0 ? (
          <EmptyState title="No search queries recorded" />
        ) : (
          <TableContainer>
            <THead>
              <TR>
                <TH>Query</TH>
                <TH className="w-24 text-right">Count</TH>
              </TR>
            </THead>
            <TBody>
              {searches.map((s, i) => (
                <TR key={i}>
                  <TD className="text-sm">{s.query}</TD>
                  <TD className="text-right tabular-nums text-muted">{s.count}</TD>
                </TR>
              ))}
            </TBody>
          </TableContainer>
        )}
      </Collapsible>
    </div>
  );
}

