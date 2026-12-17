import Link from "next/link";
import { ArrowRight, ExternalLink } from "lucide-react";
import type { PlatformAction } from "@/lib/platformActions";
import { pct, truncate } from "@/lib/format";
import MoreDetail from "@/components/MoreDetail";

/** Fix by site (JA-08, SC-07): the platforms coding agents read most, each
 *  with one action and the page it is about; who was installed after reading
 *  it and the pages read open on Fix this. Sits in the Overview's Fixes
 *  section and leads the Sources and Pages pages. */
export default function PlatformActions({
  platforms,
  brand,
  limit,
  moreHref,
  title = "Fix by site",
}: {
  platforms: PlatformAction[];
  brand: string;
  limit?: number;
  /** Shown as "All platforms" when the list is cut short, e.g. on the Overview. */
  moreHref?: string;
  title?: string;
}) {
  const shown = limit ? platforms.slice(0, limit) : platforms;
  if (shown.length === 0) return null;

  return (
    <section className="mb-6 rounded-lg border border-border bg-surface">
      <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-ink">{title}</h2>
          <p className="mt-0.5 text-xs text-muted">The sites agents read most before choosing, and one fix for each.</p>
        </div>
        {moreHref && (
          <Link href={moreHref} className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent hover:underline">
            All platforms <ArrowRight size={12} />
          </Link>
        )}
      </div>
      <ol className="divide-y divide-border">
        {shown.map((p, i) => (
          <li key={p.id} className="grid gap-3 px-4 py-4 md:grid-cols-[180px_minmax(0,1fr)]">
            <div>
              <div className="flex items-baseline gap-2">
                <span className="text-xs tabular-nums text-muted">{i + 1}</span>
                <span className="text-sm font-semibold text-ink">{p.name}</span>
              </div>
              <div className="mt-1 text-xs text-muted">
                Read in <span className="font-medium tabular-nums text-ink">{pct(p.pct_sessions)}</span> of sessions
              </div>
              <div className="text-xs text-muted">
                {brand} installed in <span className="font-medium tabular-nums text-ink">{pct(p.brand_installed_pct)}</span> of those
              </div>
            </div>

            <div className="min-w-0 space-y-2">
              {/* SC-07: every row leads with its action item and the page it is about. */}
              <p className="break-words text-sm font-medium text-ink">{p.step}</p>
              {p.kind === "rivals" && p.step_url ? (
                // SC-08: the competitor page next to the client's own page for the same scenarios.
                <div className="space-y-0.5">
                  <PageLink label="Theirs" url={p.step_url} />
                  {p.equivalent_url ? (
                    <PageLink label="Yours" url={p.equivalent_url} />
                  ) : (
                    <div className="text-[11px] text-warning-ink">Yours: none read for these scenarios</div>
                  )}
                </div>
              ) : (
                p.step_url && <PageLink url={p.step_url} />
              )}

              {/* SC-05: why, who won here, our pages against the rival's, and the pages themselves open on Fix this. */}
              <MoreDetail label="Fix this" className="space-y-2">
              <p className="break-words text-xs text-ink [overflow-wrap:anywhere]">{p.action}</p>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                <span>Installed after reading:</span>
                {p.installed_after.map((w) => (
                  <span
                    key={w.name}
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${
                      w.is_brand ? "border-accent/30 bg-accent/10 font-medium text-accent" : "border-border bg-bg text-muted"
                    }`}
                  >
                    {w.name} <span className="tabular-nums">×{w.count}</span>
                  </span>
                ))}
              </div>

              {p.brand_sessions !== null && (
                <div className="text-[11px] text-muted">
                  Your pages here read in <span className="font-medium tabular-nums text-ink">{p.brand_sessions}</span> session
                  {p.brand_sessions === 1 ? "" : "s"}
                  {p.top_rival && (
                    <>
                      {" "}· {p.top_rival.name}&apos;s in <span className="font-medium tabular-nums text-ink">{p.top_rival.n_sessions}</span>
                    </>
                  )}
                </div>
              )}

              <div className="space-y-0.5">
                {p.top_pages.map((pg) => (
                  <div key={pg.url}>
                  <a
                    href={pg.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="flex max-w-full items-center gap-1 font-mono text-[11px] text-muted hover:text-ink hover:underline"
                    title={`${pg.url} - read in ${pg.n_sessions} session${pg.n_sessions === 1 ? "" : "s"}`}
                  >
                    <span className="truncate">{truncate(pg.url.replace(/^https?:\/\//, ""), 80)}</span>
                    <span className="shrink-0 tabular-nums">×{pg.n_sessions}</span>
                    {pg.owner && <span className="shrink-0">· {pg.owner}</span>}
                    <ExternalLink size={10} className="shrink-0" />
                  </a>
                  {/* SC-08: each competitor page with the client's own page for the same scenarios. */}
                  {pg.equivalent !== undefined && (
                    <div className="mb-1 pl-3">
                      {pg.equivalent ? (
                        <PageLink label="Yours" url={pg.equivalent.url} />
                      ) : (
                        <span className="text-[11px] text-warning-ink">Yours: none read for these scenarios</span>
                      )}
                    </div>
                  )}
                  </div>
                ))}

              </div>
              </MoreDetail>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function PageLink({ url, label }: { url: string; label?: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      className="flex max-w-full items-center gap-1 font-mono text-[11px] text-accent hover:underline"
    >
      {label && <span className="shrink-0 font-sans text-muted">{label}:</span>}
      <span className="truncate">{truncate(url.replace(/^https?:\/\//, ""), 80)}</span>
      <ExternalLink size={10} className="shrink-0" />
    </a>
  );
}
