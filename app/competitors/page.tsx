import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import { TableContainer, THead, TBody, TR, TH, TD } from "@/components/Table";
import VisibilityBar from "@/components/VisibilityBar";
import { getOverview, getVisibility, getVisibilityByVertical } from "@/lib/metrics";
import { getVerticals } from "@/lib/queries";
import { pct } from "@/lib/format";

function heatCellStyle(firstPct: number, isBrand: boolean) {
  const alpha = firstPct > 0 ? Math.min(1, 0.12 + firstPct * 1.1) : 0;
  const color = isBrand ? "213,246,90" : "25,184,137";
  return { backgroundColor: `rgba(${color},${alpha})` };
}

export default async function CompetitorsPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const { category = "cloudinary" } = await searchParams;

  const overview = await getOverview(category);
  const visibility = await getVisibility(category);
  const byVertical = await getVisibilityByVertical(category);
  const verticals = await getVerticals(category);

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
        meta="Every entity that shows up in an answer, ranked by how often it's the first pick."
      />

      {visibility.length === 0 ? (
        <EmptyState title="No competitor data yet" message="Ingest sessions for this category first." />
      ) : (
        <TableContainer>
          <THead>
            <TR>
              <TH className="w-44">Entity</TH>
              <TH className="w-20">Role</TH>
              <TH className="w-40">Visibility</TH>
              <TH className="text-right">First %</TH>
              <TH className="text-right">Seen %</TH>
              <TH className="text-right">SOV %</TH>
              <TH className="text-right">n first</TH>
              <TH className="text-right">n seen</TH>
              <TH>By vertical (first %)</TH>
            </TR>
          </THead>
          <TBody>
            {visibility.map((e) => {
              const isBrand = e.entity_id === overview?.brand_entity_id;
              const row = heatmap.get(e.entity_id);
              return (
                <TR key={e.entity_id} className={isBrand ? "bg-accent/[0.06]" : ""}>
                  <TD>
                    <Link
                      href={`/competitors/${e.entity_id}?category=${category}`}
                      className={`font-medium hover:underline ${isBrand ? "text-accent" : "text-ink"}`}
                    >
                      {e.name}
                    </Link>
                  </TD>
                  <TD className="text-xs capitalize text-muted">{e.role}</TD>
                  <TD>
                    <VisibilityBar
                      firstPct={e.first_pct}
                      seenPct={e.seen_pct}
                      highlight={isBrand}
                      hideName
                      hideLabel
                      compact
                    />
                  </TD>
                  <TD className="text-right tabular-nums">{pct(e.first_pct)}</TD>
                  <TD className="text-right tabular-nums">{pct(e.seen_pct)}</TD>
                  <TD className="text-right tabular-nums">{pct(e.sov_pct)}</TD>
                  <TD className="text-right tabular-nums text-muted">{e.n_first}</TD>
                  <TD className="text-right tabular-nums text-muted">{e.n_seen}</TD>
                  <TD>
                    <div className="flex gap-1">
                      {verticals.map((v) => {
                        const fp = row?.get(v.slug) ?? 0;
                        return (
                          <div
                            key={v.slug}
                            title={`${v.name}: ${pct(fp)} first`}
                            className="h-5 w-6 shrink-0 rounded-sm border border-border/70"
                            style={heatCellStyle(fp, isBrand)}
                          />
                        );
                      })}
                    </div>
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </TableContainer>
      )}
    </div>
  );
}
