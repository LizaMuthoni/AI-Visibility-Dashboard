import { DEFAULT_CATEGORY } from "@/lib/defaultCategory";
import { considered } from "@/lib/outcomes";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import AssistantEntry from "@/components/AssistantEntry";
import EmptyState, { NO_STUDY_YET_MESSAGE, NO_STUDY_ACTION } from "@/components/EmptyState";
import Collapsible from "@/components/Collapsible";
import InlineFixCard from "@/components/InlineFixCard";
import { TableContainer, THead, TBody, TR, TH, TD } from "@/components/Table";
import VisibilityBar from "@/components/VisibilityBar";
import BrandLogo from "@/components/BrandLogo";
import CompetitorsChart from "@/components/CompetitorsChart";
import { getOverview, getVisibility, getVisibilityByVertical } from "@/lib/metrics";
import { getVerticals, getEntities, getFixes } from "@/lib/queries";
import { pickRelevantFixes } from "@/lib/fixMatching";
import { pct } from "@/lib/format";
import { currentGroup } from "@/lib/agentGroupServer";

function heatCellStyle(firstPct: number, isBrand: boolean) {
  const alpha = firstPct > 0 ? Math.min(1, 0.12 + firstPct * 1.1) : 0;
  const color = isBrand ? "29,106,67" : "227,154,134";
  return { backgroundColor: `rgba(${color},${alpha})` };
}

export default async function CompetitorsPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const { category = DEFAULT_CATEGORY } = await searchParams;
  const group = await currentGroup();

  const [overview, visibility, byVertical, verticals, entities, fixes] = await Promise.all([
    getOverview(category, group),
    getVisibility(category, group),
    getVisibilityByVertical(category, group),
    getVerticals(category),
    getEntities(category),
    getFixes(category),
  ]);
  const verticalLabel = new Map(verticals.map((v) => [v.slug, v.name]));
  const domainByName = new Map(entities.map((e) => [e.name, e.domains[0] ?? null]));
  const relevantFixes = pickRelevantFixes(fixes, ["competitor", "comparison", "versus", "rival", "vs "]);

  // entity_id -> vertical_slug -> first_pct
  const heatmap = new Map<string, Map<string, number>>();
  for (const v of byVertical) {
    for (const e of v.entities) {
      if (!heatmap.has(e.entity_id)) heatmap.set(e.entity_id, new Map());
      heatmap.get(e.entity_id)!.set(v.vertical, e.first_pct);
    }
  }

  return (
    <div className="p-8">
      <PageHeader
        title="Competitors"
        meta="Every entity that shows up in an answer, ranked by how often it's installed."
        right={<AssistantEntry category={category} returnPath={`/competitors?category=${category}`} topic="the competitor ranking" />}
      />

      {visibility.length === 0 ? (
        <EmptyState title="No competitor data yet" message={NO_STUDY_YET_MESSAGE} action={NO_STUDY_ACTION} />
      ) : (
        <>
          <div className="mb-6 rounded-lg border border-border bg-surface p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-ink">Top entities by installed rate</h2>
              <div className="flex items-center gap-4 text-[11px] text-muted">
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: "var(--k-accent)" }} />
                  Installed
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: "var(--k-chart-seen)" }} />
                  Considered
                </span>
              </div>
            </div>
            <CompetitorsChart
              data={visibility.slice(0, 8).map((e) => ({
                name: e.name,
                first: Math.round(e.first_pct * 100),
                seen: Math.round(considered(e.seen_pct, e.first_pct) * 100),
                isBrand: e.entity_id === overview?.brand_entity_id,
              }))}
            />
          </div>

          <TableContainer>
            <THead>
              <TR>
                <TH className="w-44">Entity</TH>
                <TH className="w-20">Role</TH>
                <TH>Visibility</TH>
                <TH className="w-20 text-right">SOV %</TH>
                <TH className="w-20 text-right">n first</TH>
                <TH className="w-20 text-right">n considered</TH>
              </TR>
            </THead>
            <TBody>
              {visibility.map((e) => {
                const isBrand = e.entity_id === overview?.brand_entity_id;
                return (
                  <TR key={e.entity_id} className={isBrand ? "bg-accent/[0.06]" : ""}>
                    <TD>
                      <Link
                        href={`/competitors/${e.entity_id}?category=${category}`}
                        className={`flex items-center gap-1.5 font-medium hover:underline ${isBrand ? "text-accent" : "text-ink"}`}
                      >
                        <BrandLogo name={e.name} domain={domainByName.get(e.name)} size={16} />
                        {e.name}
                      </Link>
                    </TD>
                    <TD className="text-xs capitalize text-muted">{e.role}</TD>
                    <TD>
                      <VisibilityBar firstPct={e.first_pct} seenPct={e.seen_pct} highlight={isBrand} hideName />
                    </TD>
                    <TD className="text-right tabular-nums">{pct(e.sov_pct)}</TD>
                    <TD className="text-right tabular-nums text-muted">{e.n_first}</TD>
                    <TD className="text-right tabular-nums text-muted">{considered(e.n_seen, e.n_first)}</TD>
                  </TR>
                );
              })}
            </TBody>
          </TableContainer>

          {verticals.length > 0 && (
            <section className="mt-8">
              <h2 className="mb-1 text-sm font-semibold text-ink">Visibility by vertical</h2>
              <p className="mb-3 text-xs text-muted">
                Installed rate per entity, broken out by vertical/use case. Darker = installed more often.
              </p>
              <div className="overflow-x-auto rounded-lg border border-border bg-surface">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-border">
                      <th className="sticky left-0 z-10 min-w-[160px] bg-surface px-3 py-2 text-left text-xs font-semibold text-muted">
                        Entity
                      </th>
                      {verticals.map((v) => (
                        <th
                          key={v.slug}
                          title={v.headline_question ?? v.name}
                          className="min-w-[88px] px-2 py-2 text-left text-[11px] font-medium text-muted"
                        >
                          {v.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {visibility.map((e) => {
                      const isBrand = e.entity_id === overview?.brand_entity_id;
                      const row = heatmap.get(e.entity_id);
                      return (
                        <tr key={e.entity_id} className="border-b border-border/60 last:border-0">
                          <td
                            className={`sticky left-0 z-10 bg-surface px-3 py-2 text-xs font-medium ${
                              isBrand ? "text-accent" : "text-ink"
                            }`}
                          >
                            {e.name}
                          </td>
                          {verticals.map((v) => {
                            const fp = row?.get(v.slug) ?? 0;
                            return (
                              <td key={v.slug} className="px-2 py-2">
                                <div
                                  title={`${verticalLabel.get(v.slug) ?? v.slug}: ${pct(fp)} installed`}
                                  className="flex h-6 w-full items-center justify-center rounded-sm border border-border/70 text-[10px] tabular-nums text-ink/70"
                                  style={heatCellStyle(fp, isBrand)}
                                >
                                  {fp > 0 ? pct(fp) : ""}
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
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
        </>
      )}
    </div>
  );
}

