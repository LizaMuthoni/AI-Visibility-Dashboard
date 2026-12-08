import { DEFAULT_CATEGORY } from "@/lib/defaultCategory";
import { considered } from "@/lib/outcomes";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import TagChip from "@/components/TagChip";
import { TableContainer, THead, TBody, TR, TH, TD } from "@/components/Table";
import { getOverview, getVisibility } from "@/lib/metrics";
import {
  getEntity,
  getEntityWins,
  getEntityWinDomains,
  getEntityInstallSnippets,
  getEntityInstallReasons,
} from "@/lib/queries";
import { pct } from "@/lib/format";
import { currentGroup } from "@/lib/agentGroupServer";

export default async function CompetitorDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ entityId: string }>;
  searchParams: Promise<{ category?: string }>;
}) {
  const { entityId } = await params;
  const { category = DEFAULT_CATEGORY } = await searchParams;
  const group = await currentGroup();

  const [entity, overview, visibility, wins, domains, snippets, installReasons] = await Promise.all([
    getEntity(category, entityId),
    getOverview(category, group),
    getVisibility(category, group),
    getEntityWins(category, entityId, group),
    getEntityWinDomains(category, entityId, group),
    getEntityInstallSnippets(category, entityId, group),
    getEntityInstallReasons(category, entityId, group),
  ]);
  const stats = visibility.find((v) => v.entity_id === entityId);

  if (!entity) {
    return (
      <div className="p-8">
        <Link
          href={`/competitors?category=${category}`}
          className="mb-4 flex w-fit items-center gap-1 text-xs text-muted hover:text-ink"
        >
          <ArrowLeft size={12} /> Back to competitors
        </Link>
        <EmptyState title="Entity not found" message={`No entity "${entityId}" in "${category}".`} />
      </div>
    );
  }

  const isBrand = entityId === overview?.brand_entity_id;

  return (
    <div className="p-8">
      <Link
        href={`/competitors?category=${category}`}
        className="mb-4 flex w-fit items-center gap-1 text-xs text-muted hover:text-ink"
      >
        <ArrowLeft size={12} /> Back to competitors
      </Link>

      <PageHeader
        title={entity.name}
        meta={`${entity.role}${entity.domains.length ? " · " + entity.domains.join(", ") : ""}`}
        right={
          isBrand && (
            <span className="rounded-full border border-accent/30 bg-accent/10 px-3 py-1 text-xs font-medium text-accent">
              this is the brand
            </span>
          )
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-border bg-surface p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-muted">Installed %</div>
          <div className="mt-2 text-2xl font-semibold text-ink">{pct(stats?.first_pct ?? 0)}</div>
        </div>
        <div className="rounded-lg border border-border bg-surface p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-muted">Considered %</div>
          <div className="mt-2 text-2xl font-semibold text-ink">{pct(considered(stats?.seen_pct ?? 0, stats?.first_pct ?? 0))}</div>
        </div>
        <div className="rounded-lg border border-border bg-surface p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-muted">SOV %</div>
          <div className="mt-2 text-2xl font-semibold text-ink">{pct(stats?.sov_pct ?? 0)}</div>
        </div>
      </div>

      <section className="mt-8">
        <h2 className="mb-3 text-sm font-semibold text-ink">Questions {entity.name} wins</h2>
        {wins.length === 0 ? (
          <EmptyState title="No wins yet" message={`${entity.name} hasn't been installed in any session.`} />
        ) : (
          <TableContainer>
            <THead>
              <TR>
                <TH>Question</TH>
                <TH>Vertical</TH>
                <TH>Intent</TH>
                <TH>Phrasing</TH>
                <TH></TH>
              </TR>
            </THead>
            <TBody>
              {wins.map((w) => (
                <TR key={w.session_id}>
                  <TD className="font-mono text-xs text-muted">{w.question_id}</TD>
                  <TD className="text-xs">{w.vertical}</TD>
                  <TD className="text-xs text-muted">{w.intent ?? "-"}</TD>
                  <TD className="text-xs uppercase text-muted">{w.phrasing_id}</TD>
                  <TD>
                    <Link
                      href={`/sessions/${w.session_id}?category=${category}`}
                      className="text-xs font-medium text-accent hover:underline"
                    >
                      view session
                    </Link>
                  </TD>
                </TR>
              ))}
            </TBody>
          </TableContainer>
        )}
      </section>

      <section className="mt-8">
        <h2 className="mb-1 text-sm font-semibold text-ink">Why {entity.name} gets installed</h2>
        <p className="mb-3 text-xs text-muted">
          The agent's own stated reason each time it installed {entity.name}, plus the pages it read first (docs,
          GitHub, Medium, etc) in that same session.
        </p>
        {installReasons.length === 0 ? (
          <EmptyState title="No reasons recorded" message={`${entity.name} hasn't been installed with a recorded reason yet.`} />
        ) : (
          <div className="space-y-3">
            {installReasons.map((r) => (
              <div key={r.session_id} className="rounded-lg border border-border bg-surface p-4">
                <p className="text-sm leading-relaxed text-ink">{r.reason}</p>
                {r.sources.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-border/60 pt-2.5">
                    {r.sources.map((s, i) => (
                      <a
                        key={i}
                        href={s.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="max-w-xs truncate rounded-full border border-border bg-bg px-2.5 py-1 text-[11px] text-muted transition hover:border-accent hover:text-accent"
                        title={s.url}
                      >
                        {s.title || s.domain || s.url}
                      </a>
                    ))}
                  </div>
                )}
                <Link
                  href={`/sessions/${r.session_id}?category=${category}`}
                  className="mt-2 inline-block text-[11px] font-medium text-accent hover:underline"
                >
                  view full session
                </Link>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="mt-8">
        <h2 className="mb-3 text-sm font-semibold text-ink">
          Sources read in sessions {entity.name} won
        </h2>
        {domains.length === 0 ? (
          <EmptyState title="No source data" />
        ) : (
          <TableContainer>
            <THead>
              <TR>
                <TH>Domain</TH>
                <TH>Tag</TH>
                <TH className="text-right">n sessions</TH>
              </TR>
            </THead>
            <TBody>
              {domains.map((d) => (
                <TR key={d.domain}>
                  <TD className="text-sm">{d.domain}</TD>
                  <TD>
                    <TagChip tag={d.tag} />
                  </TD>
                  <TD className="text-right tabular-nums">{d.n_sessions}</TD>
                </TR>
              ))}
            </TBody>
          </TableContainer>
        )}
      </section>

      <section className="mt-8">
        <h2 className="mb-3 text-sm font-semibold text-ink">Install snippets found</h2>
        {snippets.length === 0 ? (
          <EmptyState title="No install snippets recorded" />
        ) : (
          <div className="space-y-2">
            {snippets.map((s, i) => (
              <pre
                key={i}
                className="overflow-x-auto rounded-md border border-border bg-ink px-3 py-2 text-xs text-bg"
              >
                <code>{s}</code>
              </pre>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
