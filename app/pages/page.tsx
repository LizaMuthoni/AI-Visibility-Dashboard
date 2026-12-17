import { DEFAULT_CATEGORY } from "@/lib/defaultCategory";
import { ExternalLink } from "lucide-react";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import SourcesPagesTabs from "@/components/SourcesPagesTabs";
import FilterChips from "@/components/FilterChips";
import TagChip, { TAG_LABELS } from "@/components/TagChip";
import EmptyState from "@/components/EmptyState";
import Collapsible from "@/components/Collapsible";
import InlineFixCard from "@/components/InlineFixCard";
import { TableContainer, THead, TBody, TR, TH, TD } from "@/components/Table";
import { getSources, getOverview } from "@/lib/metrics";
import { getPagesFiltered, getVerticals, getFixes, getPlatformActions, type FilteredPageRow } from "@/lib/queries";
import PlatformActions from "@/components/PlatformActions";
import { pickRelevantFixes } from "@/lib/fixMatching";
import { truncate } from "@/lib/format";
import { currentGroup } from "@/lib/agentGroupServer";

function PagesTable({ pages }: { pages: FilteredPageRow[] }) {
  return (
    <TableContainer>
      <THead>
        <TR>
          <TH>URL</TH>
          <TH className="text-right">n sessions</TH>
          <TH>Who won when this page was read</TH>
        </TR>
      </THead>
      <TBody>
        {pages.map((p) => (
          <TR key={p.url}>
            <TD className="max-w-xs">
              <a
                href={p.url}
                target="_blank"
                rel="noreferrer noopener"
                className="flex items-center gap-1 text-sm text-ink hover:text-accent hover:underline"
                title={p.url}
              >
                <span className="truncate">{truncate(p.url.replace(/^https?:\/\//, ""), 60)}</span>
                <ExternalLink size={11} className="shrink-0 text-muted" />
              </a>
            </TD>
            <TD className="text-right tabular-nums">{p.n_sessions}</TD>
            <TD>
              <div className="flex flex-wrap gap-1">
                {p.winners.slice(0, 5).map((w, i) => (
                  <span
                    key={i}
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${
                      w.is_brand
                        ? "border-accent/30 bg-accent/10 text-accent font-medium"
                        : "border-border bg-bg text-muted"
                    }`}
                  >
                    {w.name} <span className="tabular-nums">×{w.count}</span>
                  </span>
                ))}
              </div>
            </TD>
          </TR>
        ))}
      </TBody>
    </TableContainer>
  );
}

export default async function PagesPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; tag?: string; vertical?: string }>;
}) {
  const { category = DEFAULT_CATEGORY, tag, vertical } = await searchParams;

  const group = await currentGroup();

  const [allSources, verticals, overview, fixes, pages, platforms] = await Promise.all([
    getSources(category, group),
    getVerticals(category),
    getOverview(category, group),
    getFixes(category),
    getPagesFiltered(category, { tag, vertical, group }),
    // Unfiltered on purpose: the platforms to act on don't change with the table filters below.
    getPlatformActions(category, group).catch(() => []),
  ]);
  const tags = [...new Set(allSources.map((s) => s.tag))].sort();
  const relevantFixes = pickRelevantFixes(fixes, ["page", "docs", "documentation", "content", "landing"]);

  const tagChips = [
    { label: "All tags", href: `/pages?category=${category}${vertical ? `&vertical=${vertical}` : ""}`, active: !tag },
    ...tags.map((t) => ({
      label: TAG_LABELS[t] ?? t,
      href: `/pages?category=${category}${vertical ? `&vertical=${vertical}` : ""}&tag=${t}`,
      active: tag === t,
    })),
  ];

  const verticalChips = [
    { label: "All verticals", href: `/pages?category=${category}${tag ? `&tag=${tag}` : ""}`, active: !vertical },
    ...verticals.map((v) => ({
      label: v.name,
      href: `/pages?category=${category}${tag ? `&tag=${tag}` : ""}&vertical=${v.slug}`,
      active: vertical === v.slug,
    })),
  ];

  return (
    <div className="p-8">
      <SourcesPagesTabs current="/pages" category={category} />
      <PageHeader title="Pages" meta="The most-fetched URLs, and what agents installed after reading them." />

      <PlatformActions platforms={platforms} brand={overview?.brand_name ?? category} title="What to fix on these sites" />

      <div className="mb-4 space-y-2">
        <div>
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Vertical</div>
          <FilterChips items={verticalChips} />
        </div>
        <div>
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Tag</div>
          <FilterChips items={tagChips} />
        </div>
      </div>

      {pages.length === 0 ? (
        <EmptyState title="No pages match these filters" />
      ) : tag ? (
        <PagesTable pages={pages} />
      ) : (
        <div className="space-y-3">
          {tags.map((t) => {
            const group = pages.filter((p) => p.tag === t);
            if (group.length === 0) return null;
            return (
              <Collapsible
                key={t}
                title={TAG_LABELS[t] ?? t}
                defaultOpen={t === "yours" || t === "rival"}
                meta={<span className="text-xs text-muted">{group.length} page{group.length === 1 ? "" : "s"}</span>}
              >
                <PagesTable pages={group} />
              </Collapsible>
            );
          })}
        </div>
      )}

      {relevantFixes.length > 0 && (
        <div className="mt-6">
          <Collapsible
            title="Relevant fixes"
            meta={
              <Link
                href={`/fixes?category=${category}`}
                className="flex items-center gap-1 text-xs font-medium text-accent hover:underline"
              >
                View fix list
              </Link>
            }
          >
            <div className="space-y-2">
              {relevantFixes.map((f) => (
                <InlineFixCard key={f.id} fix={f} brand={overview?.brand_name ?? category} category={category} />
              ))}
            </div>
          </Collapsible>
        </div>
      )}
    </div>
  );
}

