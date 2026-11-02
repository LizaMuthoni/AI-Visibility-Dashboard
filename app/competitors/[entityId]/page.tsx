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
} from "@/lib/queries";
import { pct } from "@/lib/format";

export default async function CompetitorDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ entityId: string }>;
  searchParams: Promise<{ category?: string }>;
}) {
  const { entityId } = await params;
  const { category = "cloudinary" } = await searchParams;

  const entity = await getEntity(category, entityId);
  const overview = await getOverview(category);
  const visibility = await getVisibility(category);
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
  const wins = await getEntityWins(category, entityId);
  const domains = await getEntityWinDomains(category, entityId);
  const snippets = await getEntityInstallSnippets(category, entityId);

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
          <div className="text-xs font-medium uppercase tracking-wide text-muted">Seen %</div>
          <div className="mt-2 text-2xl font-semibold text-ink">{pct(stats?.seen_pct ?? 0)}</div>
        </div>
        <div className="rounded-lg border border-border bg-surface p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-muted">SOV %</div>
          <div className="mt-2 text-2xl font-semibold text-ink">{pct(stats?.sov_pct ?? 0)}</div>
        </div>
      </div>

      <section className="mt-8">
        <h2 className="mb-3 text-sm font-semibold text-ink">Questions {entity.name} wins</h2>
        {wins.length === 0 ? (
          <EmptyState title="No wins yet" message={`${entity.name} hasn't been the top pick in any session.`} />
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
        <h2 className="mb-3 text-sm font-semibold text-ink">Install snippets seen</h2>
        {snippets.length === 0 ? (
          <EmptyState title="No install snippets recorded" />
        ) : (
          <div className="space-y-2">
            {snippets.map((s, i) => (
              <pre
                key={i}
                className="overflow-x-auto rounded-md border border-border bg-ink px-3 py-2 text-xs text-white"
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
