import Collapsible from "@/components/Collapsible";
import TagChip from "@/components/TagChip";
import { TableContainer, THead, TBody, TR, TH, TD } from "@/components/Table";
import type { RegistryCoverage as Coverage, RegistryMetrics } from "@/lib/registries";
import { pct } from "@/lib/format";

function PackageList({ registry }: { registry: RegistryMetrics }) {
  if (registry.packages.length === 0) return <span className="text-xs text-muted">Search or listing pages only</span>;
  return (
    <div className="space-y-0.5">
      {registry.packages.slice(0, 4).map((p) => (
        <div key={p.package} className="flex max-w-[260px] items-center gap-1.5">
          <a
            href={p.url}
            target="_blank"
            rel="noreferrer"
            className="truncate font-mono text-[11px] text-muted hover:text-ink hover:underline"
            title={`${p.package} - opened in ${p.n_sessions} session${p.n_sessions === 1 ? "" : "s"}${p.cited ? ", cited" : ""}`}
          >
            {p.package}
          </a>
          {p.role === "brand" && <TagChip tag="yours" />}
          {p.role === "competitor" && <TagChip tag="rival" label={p.entity_name} />}
        </div>
      ))}
    </div>
  );
}

function BrandCell({ registry }: { registry: RegistryMetrics }) {
  if (registry.brand_sessions > 0) {
    return (
      <span className="text-xs">
        Found in <span className="font-medium tabular-nums">{registry.brand_sessions}</span>
        {registry.brand_cited_sessions > 0 && <span className="text-muted">, cited in {registry.brand_cited_sessions}</span>}
      </span>
    );
  }
  if (registry.brand_listed.length > 0) return <span className="text-xs text-muted">Published, not found</span>;
  return <span className="text-xs text-muted">Not listed</span>;
}

export default function RegistryCoverage({ coverage, brand }: { coverage: Coverage | null; brand: string }) {
  if (!coverage || coverage.registries.length === 0) return null;
  // GitHub lists owners and repositories, not installable packages.
  const published = coverage.registries.filter((r) => r.brand_listed.length > 0 && r.registry !== "github");
  const reached = coverage.registries.filter((r) => r.n_sessions > 0).length;

  return (
    <Collapsible
      title="Package registries"
      defaultOpen
      meta={
        <span className="text-xs text-muted">
          {reached} registr{reached === 1 ? "y" : "ies"} opened by agents
        </span>
      }
    >
      {coverage.gaps.length > 0 && (
        <ul className="mb-3 space-y-1 rounded-md border border-warning/40 bg-warning-soft p-3 text-xs text-warning-ink">
          {coverage.gaps.map((g) => (
            <li key={`${g.registry}-${g.kind}`}>{g.message}</li>
          ))}
        </ul>
      )}
      {!coverage.inventory_configured && (
        <p className="mb-3 text-xs text-muted">
          {brand}&apos;s published packages aren&apos;t listed in the category file yet, so packages are matched by name and
          registries with no {brand} package can&apos;t be flagged.
        </p>
      )}

      <TableContainer>
        <THead>
          <TR>
            <TH className="w-36">Registry</TH>
            <TH>% of sessions</TH>
            <TH className="text-right">n pages</TH>
            <TH className="text-right">% cited</TH>
            <TH className="w-36">{brand}</TH>
            <TH className="w-64">Packages opened</TH>
          </TR>
        </THead>
        <TBody>
          {coverage.registries.map((r) => (
            <TR key={r.registry}>
              <TD>
                <div className="text-sm font-medium">{r.name}</div>
                <div className="text-[11px] text-muted">{r.languages.join(", ")}</div>
              </TD>
              <TD className="text-xs tabular-nums text-muted">{pct(r.pct_sessions)}</TD>
              <TD className="text-right tabular-nums">{r.n_pages}</TD>
              <TD className="text-right tabular-nums">{r.n_sessions > 0 ? pct(r.pct_cited) : "-"}</TD>
              <TD>
                <BrandCell registry={r} />
              </TD>
              <TD>
                {r.n_sessions > 0 ? <PackageList registry={r} /> : <span className="text-xs text-muted">Not opened</span>}
              </TD>
            </TR>
          ))}
        </TBody>
      </TableContainer>

      {published.length > 0 && (
        <details className="mt-3 text-xs">
          <summary className="cursor-pointer text-muted hover:text-ink">How developers install {brand}, by language</summary>
          <TableContainer>
            <THead>
              <TR>
                <TH className="w-40">Language</TH>
                <TH className="w-36">Registry</TH>
                <TH>Install</TH>
              </TR>
            </THead>
            <TBody>
              {published.flatMap((r) =>
                r.brand_listed.map((p) => (
                  <TR key={`${r.registry}-${p.package}`}>
                    <TD className="text-xs">{r.languages.join(", ")}</TD>
                    <TD className="text-xs">{r.name}</TD>
                    <TD className="font-mono text-[11px]">{p.install ?? p.package}</TD>
                  </TR>
                ))
              )}
            </TBody>
          </TableContainer>
        </details>
      )}
    </Collapsible>
  );
}
