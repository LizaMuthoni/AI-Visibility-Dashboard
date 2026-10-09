import { ExternalLink } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import FilterChips from "@/components/FilterChips";
import TagChip from "@/components/TagChip";
import EmptyState from "@/components/EmptyState";
import { TableContainer, THead, TBody, TR, TH, TD } from "@/components/Table";
import { getSources } from "@/lib/metrics";
import { getPagesFiltered, getVerticals } from "@/lib/queries";
import { truncate } from "@/lib/format";

export default async function PagesPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; tag?: string; vertical?: string }>;
}) {
  const { category = "cloudinary", tag, vertical } = await searchParams;

  const allSources = await getSources(category);
  const tags = [...new Set(allSources.map((s) => s.tag))].sort();
  const verticals = await getVerticals(category);

  const pages = await getPagesFiltered(category, { tag, vertical });

  const tagChips = [
    { label: "All tags", href: `/pages?category=${category}${vertical ? `&vertical=${vertical}` : ""}`, active: !tag },
    ...tags.map((t) => ({
      label: t,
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
      <PageHeader title="Pages" meta="The most-fetched URLs, and who agents recommended after reading them." />
      <FilterChips items={verticalChips} />
      <FilterChips items={tagChips} />

      {pages.length === 0 ? (
        <EmptyState title="No pages match these filters" />
      ) : (
        <TableContainer>
          <THead>
            <TR>
              <TH>URL</TH>
              <TH className="w-28">Tag</TH>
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
                <TD>
                  <TagChip tag={p.tag} />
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
      )}
    </div>
  );
}
