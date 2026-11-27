"use client";

import { Fragment, useState } from "react";
import { ChevronDown } from "lucide-react";
import { TableContainer, THead, TBody, TR, TH, TD } from "@/components/Table";
import { pct } from "@/lib/format";
import type { ProfileCell, ProfileRow, StackProfileMetrics } from "@/lib/profileMetrics";

export interface ProfileInfo {
  id: string;
  name: string;
  os: string;
  cloud: string;
  tools: string[];
  language: string;
  size: string;
  why_common: string;
  origin: "josh" | "proposed";
}

type Measure = "first" | "seen" | "installed";

const MEASURES: { id: Measure; label: string; noun: string }[] = [
  { id: "first", label: "Picked first", noun: "picked first" },
  { id: "seen", label: "Considered", noun: "considered" },
  { id: "installed", label: "Installed", noun: "installed" },
];

function value(cell: ProfileCell | undefined, measure: Measure): number | null {
  if (!cell || cell.n_sessions === 0) return null;
  if (measure === "first") return cell.brand_first_pct;
  if (measure === "seen") return cell.brand_seen_pct;
  return cell.brand_installed_pct;
}

/** Difference from baseline, only when both sides rest on enough sessions. */
function diffFrom(cell: ProfileCell | undefined, base: ProfileCell | undefined, measure: Measure): number | null {
  const v = value(cell, measure);
  const b = value(base, measure);
  if (v === null || b === null || !cell?.enough || !base?.enough) return null;
  return v - b;
}

function points(d: number): string {
  const n = Math.round(d * 100);
  return `${n > 0 ? "+" : n < 0 ? "−" : "±"}${Math.abs(n)} pts`;
}

function Cell({ cell, base, measure, flagAt, minSessions }: { cell?: ProfileCell; base?: ProfileCell; measure: Measure; flagAt: number; minSessions: number }) {
  if (!cell || cell.n_sessions === 0) return <span className="text-caption">Not run</span>;
  const v = value(cell, measure);
  if (v === null) return <span className="text-caption">Not tracked yet</span>;
  if (!cell.enough) {
    return (
      <span className="text-caption" title={`Rates are shown from ${minSessions} sessions`}>
        Not enough runs ({cell.n_sessions})
      </span>
    );
  }
  const d = diffFrom(cell, base, measure);
  const flagged = d !== null && Math.abs(d) >= flagAt - 1e-9;
  const badge = d === null ? null : flagged ? (d < 0 ? "bg-rival-soft text-rival-ink" : "bg-positive-soft text-positive-ink") : "text-muted";
  return (
    <span className="flex flex-col gap-0.5">
      <span className="font-semibold tabular-nums text-ink">{pct(v)}</span>
      {d !== null ? (
        <span className={`w-fit rounded px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${badge}`}>{points(d)}</span>
      ) : (
        <span className="text-[11px] text-caption">No baseline</span>
      )}
    </span>
  );
}

export default function StackProfilesView({
  metrics,
  profiles,
  agentLabels,
  visibleAgents,
  showPooled,
  isStaff,
  category,
}: {
  metrics: StackProfileMetrics;
  profiles: ProfileInfo[];
  agentLabels: Record<string, string>;
  /** Agent columns this viewer may see, in display order. */
  visibleAgents: string[];
  /** False for a client limited to some agents: the pooled column would include the others. */
  showPooled: boolean;
  isStaff: boolean;
  category: string;
}) {
  const [measure, setMeasure] = useState<Measure>("first");
  const [openId, setOpenId] = useState<string | null>(null);
  const brand = metrics.brand_name || "your product";
  const noun = MEASURES.find((m) => m.id === measure)!.noun;
  const infoById = new Map(profiles.map((p) => [p.id, p]));

  const rows = metrics.profiles.filter((r) => infoById.has(r.profile_id));
  const ran = rows.filter((r) => r.all.n_sessions > 0);
  // Worst first: the profiles where the client loses most against baseline lead
  // the page; profiles without a comparable number follow, then those not run.
  const sortKey = (r: ProfileRow) => (r.all.n_sessions === 0 ? 2 : (diffFrom(r.all, r.all_baseline, measure) ?? 1));
  const sorted = [...rows].sort((a, b) => sortKey(a) - sortKey(b));
  const flaggedLosses = ran.filter((r) => {
    const d = diffFrom(r.all, r.all_baseline, measure);
    return d !== null && d <= -metrics.flag_points + 1e-9;
  });

  const columns = (showPooled ? ["__all"] : []).concat(visibleAgents);
  const cellFor = (row: ProfileRow, col: string) => (col === "__all" ? row.all : row.by_agent[col]);
  const baseFor = (col: string, row?: ProfileRow) => (col === "__all" ? (row ? row.all_baseline : metrics.baseline.all) : metrics.baseline.by_agent[col]);

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-surface p-4">
        <h2 className="text-sm font-semibold text-ink">
          {ran.length === 0
            ? `No stack-profile runs for ${brand} yet`
            : flaggedLosses.length > 0
              ? `${brand} loses ground in ${flaggedLosses.length} of ${ran.length} tech stacks`
              : `${brand} holds steady across the ${ran.length} tech stacks run so far`}
        </h2>
        <p className="mt-1 text-sm text-muted">
          Each profile is a common company setup: operating systems, cloud and the tools already in use. The same buyer questions run inside
          each setup, and every rate is compared with the same agent's runs with no setup (the baseline). Shifts of{" "}
          {Math.round(metrics.flag_points * 100)} points or more are highlighted; rates need at least {metrics.min_sessions} sessions.
        </p>
        {ran.length === 0 && (
          <p className="mt-2 text-sm text-muted">
            {isStaff ? (
              <>
                Run a coding agent with a profile, then aggregate:{" "}
                <code className="rounded bg-bg px-1 py-0.5 text-xs">npx tsx runner/run-codex.ts --category {category} --profile all</code>
                , then <code className="rounded bg-bg px-1 py-0.5 text-xs">npm run aggregate -- --category {category}</code>.
              </>
            ) : (
              "Results appear here once our team has run your questions under each profile."
            )}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Measure">
        {MEASURES.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setMeasure(m.id)}
            aria-pressed={measure === m.id}
            className={`rounded-full border px-3 py-1 text-xs font-medium ${
              measure === m.id ? "border-accent bg-accent text-accent-ink" : "border-border bg-surface text-muted hover:text-ink"
            }`}
          >
            {m.label}
          </button>
        ))}
        <span className="text-xs text-caption">
          Share of sessions where {brand} is {noun}.
        </span>
      </div>

      <TableContainer>
        <THead>
          <TR>
            <TH className="min-w-[220px]">Tech stack</TH>
            {columns.map((c) => (
              <TH key={c}>{c === "__all" ? "All agents" : (agentLabels[c] ?? c)}</TH>
            ))}
            <TH className="w-8" aria-label="Details" />
          </TR>
        </THead>
        <TBody>
          <TR className="bg-bg/40">
            <TD>
              <div className="font-medium text-ink">No profile (baseline)</div>
              <div className="text-xs text-muted">Runs in an empty folder, as on the other pages</div>
            </TD>
            {columns.map((c) => {
              const cell = baseFor(c);
              const v = value(cell, measure);
              return (
                <TD key={c}>
                  {!cell || cell.n_sessions === 0 ? (
                    <span className="text-caption">Not run</span>
                  ) : v === null ? (
                    <span className="text-caption">Not tracked yet</span>
                  ) : cell.enough ? (
                    <span className="font-semibold tabular-nums text-ink">{pct(v)}</span>
                  ) : (
                    <span className="text-caption">Not enough runs ({cell.n_sessions})</span>
                  )}
                </TD>
              );
            })}
            <TD />
          </TR>
          {sorted.map((row) => {
            const info = infoById.get(row.profile_id)!;
            const open = openId === row.profile_id;
            return (
              <Fragment key={row.profile_id}>
                <TR className="cursor-pointer hover:bg-bg/40">
                  <TD>
                    <button
                      type="button"
                      onClick={() => setOpenId(open ? null : row.profile_id)}
                      aria-expanded={open}
                      className="text-left"
                    >
                      <div className="font-medium text-ink">{info.name}</div>
                      <div className="text-xs text-muted">
                        {info.os} · {info.cloud}
                      </div>
                    </button>
                  </TD>
                  {columns.map((c) => (
                    <TD key={c} onClick={() => setOpenId(open ? null : row.profile_id)}>
                      <Cell cell={cellFor(row, c)} base={baseFor(c, row)} measure={measure} flagAt={metrics.flag_points} minSessions={metrics.min_sessions} />
                    </TD>
                  ))}
                  <TD onClick={() => setOpenId(open ? null : row.profile_id)}>
                    <ChevronDown className={`h-4 w-4 text-muted transition-transform ${open ? "rotate-180" : ""}`} />
                  </TD>
                </TR>
                {open && (
                  <TR>
                    <TD colSpan={columns.length + 2} className="bg-bg/30">
                      <ProfileDetail info={info} cell={row.all} brand={brand} />
                    </TD>
                  </TR>
                )}
              </Fragment>
            );
          })}
        </TBody>
      </TableContainer>
    </div>
  );
}

function ProfileDetail({ info, cell, brand }: { info: ProfileInfo; cell: ProfileCell; brand: string }) {
  return (
    <div className="grid gap-4 py-2 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="space-y-2 text-sm">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">The setup</h3>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          <dt className="text-muted">Devices</dt>
          <dd className="text-ink">{info.os}</dd>
          <dt className="text-muted">Cloud</dt>
          <dd className="text-ink">{info.cloud}</dd>
          <dt className="text-muted">Tools</dt>
          <dd className="text-ink">{info.tools.join(", ")}</dd>
          <dt className="text-muted">Stack</dt>
          <dd className="text-ink">{info.language}</dd>
          <dt className="text-muted">Size</dt>
          <dd className="text-ink">{info.size}</dd>
        </dl>
        <p className="text-xs text-muted">{info.why_common}</p>
      </div>
      <div className="space-y-3">
        {cell.n_sessions === 0 ? (
          <p className="text-sm text-muted">No sessions have run under this profile yet.</p>
        ) : (
          <>
            <div>
              <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Picked first most often</h3>
              <ul className="flex flex-wrap gap-2">
                {cell.top_picks.map((p) => (
                  <li
                    key={p.name}
                    className={`rounded px-2 py-0.5 text-xs font-medium ${p.role === "brand" ? "bg-accent-soft text-accent" : p.role === "competitor" ? "bg-rival-soft text-rival-ink" : "bg-neutral-soft text-muted"}`}
                  >
                    {p.name} {pct(p.first_pct)}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">
                Sessions behind it ({cell.n_sessions}{cell.sessions.length < cell.n_sessions ? `, showing ${cell.sessions.length}` : ""}, losses first)
              </h3>
              <ul className="divide-y divide-border rounded border border-border bg-surface">
                {cell.sessions.map((s) => (
                  <li key={s.session_id} className="space-y-0.5 px-3 py-2 text-sm">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-medium text-ink">{s.winner ?? "No clear pick"}</span>
                      <span className="text-xs text-muted">
                        {s.brand_position === null ? `${brand} not recommended` : s.brand_position === 1 ? `${brand} first` : `${brand} at #${s.brand_position}`} ·{" "}
                        {s.question_id}
                      </span>
                    </div>
                    {s.winner_reason && <p className="text-xs text-muted">Why: {s.winner_reason}</p>}
                    <p className="text-xs text-caption">{s.summary}</p>
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
