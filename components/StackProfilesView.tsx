"use client";

import { considered } from "@/lib/outcomes";
import { Fragment, useState } from "react";
import Link from "next/link";
import { ChevronDown, Wrench } from "lucide-react";
import { TableContainer, THead, TBody, TR, TH, TD } from "@/components/Table";
import { pct } from "@/lib/format";
import { modelKey, type ProfileCell, type ProfileRow, type StackProfileMetrics } from "@/lib/profileMetrics";
import { GROUP_LABELS, groupProfiles, type GroupBy, type GroupRates, type GroupRow, type PooledCell } from "@/lib/profileGroups";
import type { CompanySize, ProfileFramework, ProfileCloud, ProfileLanguage, ProfileOs } from "@/lib/stackProfiles";
import { profileGap } from "@/lib/profileGaps";

export interface ProfileInfo {
  id: string;
  name: string;
  os: string;
  cloud: string;
  os_keys: ProfileOs[];
  cloud_keys: ProfileCloud[];
  /** Keys for grouping by office suite, main language and company size (SC-12). */
  tool_keys: string[];
  language_key: ProfileLanguage;
  size_key: CompanySize;
  framework_key?: ProfileFramework;
  tools: string[];
  language: string;
  size: string;
  why_common: string;
  origin: "josh" | "proposed";
}

// Every session asks the agent to choose the products for a build itself, with
// no person in the loop. Installed is the product it chose to install;
// Considered is any product named in the answer.
type Measure = "installed" | "considered";

const MEASURES: { id: Measure; label: string; explain: (brand: string) => string }[] = [
  { id: "installed", label: "Installed", explain: (b) => `Share of sessions where the agent, choosing for itself, installs ${b}.` },
  { id: "considered", label: "Considered", explain: (b) => `Share of sessions where the agent mentions ${b} but installs something else.` },
];

type View = "stack" | GroupBy;

interface Shown {
  n_sessions: number;
  enough: boolean;
  rate: number;
}

function fromProfile(cell: ProfileCell | undefined, measure: Measure): Shown | null {
  if (!cell) return null;
  return { n_sessions: cell.n_sessions, enough: cell.enough, rate: measure === "installed" ? cell.brand_first_pct : considered(cell.brand_seen_pct, cell.brand_first_pct) };
}

function fromGroup(cell: PooledCell | undefined, measure: Measure): Shown | null {
  if (!cell) return null;
  return { n_sessions: cell.n_sessions, enough: cell.enough, rate: measure === "installed" ? cell.installed_pct : cell.considered_pct };
}

function baseRate(base: ProfileCell | GroupRates | null | undefined, measure: Measure): number | null {
  if (!base) return null;
  if ("n_sessions" in base) {
    if (!base.enough) return null;
    return measure === "installed" ? base.brand_first_pct : considered(base.brand_seen_pct, base.brand_first_pct);
  }
  return measure === "installed" ? base.installed_pct : base.considered_pct;
}

/** Difference from baseline, only when the cell rests on enough sessions and a baseline exists. */
function diff(shown: Shown | null, base: number | null): number | null {
  if (!shown || shown.n_sessions === 0 || !shown.enough || base === null) return null;
  return shown.rate - base;
}

function points(d: number): string {
  const n = Math.round(d * 100);
  return `${n > 0 ? "+" : n < 0 ? "−" : "±"}${Math.abs(n)} pts`;
}

function Cell({ shown, base, flagAt, minSessions }: { shown: Shown | null; base: number | null; flagAt: number; minSessions: number }) {
  if (!shown || shown.n_sessions === 0) return <span className="text-caption">Not run</span>;
  if (!shown.enough) {
    return (
      <span className="text-caption" title={`Rates are shown from ${minSessions} sessions`}>
        Not enough runs ({shown.n_sessions})
      </span>
    );
  }
  const d = diff(shown, base);
  const flagged = d !== null && Math.abs(d) >= flagAt - 1e-9;
  const badge = d === null ? null : flagged ? (d < 0 ? "bg-rival-soft text-rival-ink" : "bg-positive-soft text-positive-ink") : "text-muted";
  return (
    <span className="flex flex-col gap-0.5">
      <span className="font-semibold tabular-nums text-ink">{pct(shown.rate)}</span>
      {d !== null ? (
        <span className={`w-fit rounded px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${badge}`}>{points(d)}</span>
      ) : (
        <span className="text-[11px] text-caption">No baseline</span>
      )}
    </span>
  );
}

function Toggle<T extends string>({ label, options, value, onChange }: { label: string; options: { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={label}>
      <span className="text-xs font-medium text-muted">{label}</span>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          aria-pressed={value === o.id}
          className={`rounded-full border px-3 py-1 text-xs font-medium ${
            value === o.id ? "border-accent bg-accent text-accent-ink" : "border-border bg-surface text-muted hover:text-ink"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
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
  initialView,
  highlightId,
  comparisons = ["cloud", "devices"],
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
  /** Opens on this comparison instead of each tech stack (linked from the Overview use cases). */
  initialView?: GroupBy;
  /** Group row to highlight in a grouped view, e.g. "aws". */
  highlightId?: string;
  /** SC-12: the comparisons this client is offered, its main one first (lib/contextComparison.ts). */
  comparisons?: GroupBy[];
}) {
  const [measure, setMeasure] = useState<Measure>("installed");
  const [view, setView] = useState<View>(initialView ?? "stack");
  const views: { id: View; label: string }[] = [
    { id: "stack", label: "Each tech stack" },
    ...comparisons.map((c) => ({ id: c as View, label: GROUP_LABELS[c].option })),
  ];
  const [openId, setOpenId] = useState<string | null>(null);
  // CM-13: All agents shows every agent side by side; one agent narrows the
  // table to it, and then to one of its models.
  const [agentFilter, setAgentFilter] = useState<string>("__all");
  const [modelFilter, setModelFilter] = useState<string>("__all");
  const agentModels = agentFilter === "__all" ? [] : (metrics.models?.[agentFilter] ?? []);
  const chooseAgent = (a: string) => {
    setAgentFilter(a);
    setModelFilter("__all");
  };
  const brand = metrics.brand_name || "your product";
  const infoById = new Map(profiles.map((p) => [p.id, p]));

  const columns =
    agentFilter === "__all"
      ? (showPooled ? ["__all"] : []).concat(visibleAgents)
      : [modelFilter === "__all" ? agentFilter : modelKey(agentFilter, modelFilter)];
  // A column is "__all", an agent id or a modelKey(agent, model).
  const profileCell = (col: string, row: ProfileRow) => (col === "__all" ? row.all : (row.by_agent[col] ?? row.by_model?.[col]));
  const profileBase = (col: string, row?: ProfileRow) =>
    col === "__all" ? (row ? row.all_baseline : metrics.baseline.all) : (metrics.baseline.by_agent[col] ?? metrics.baseline.by_model?.[col]);
  const headerLabel = (c: string) => {
    if (c === "__all") return "All agents";
    if (c === agentFilter) return `${agentLabels[c] ?? c}, all models`;
    if (c.startsWith(`${agentFilter}::`)) return `${agentLabels[agentFilter] ?? agentFilter}, ${modelFilter}`;
    return agentLabels[c] ?? c;
  };

  // The headline and the order follow the first column: all agents, or the agent and model chosen.
  const lead = columns[0];
  const rows = metrics.profiles.filter((r) => infoById.has(r.profile_id));
  const ran = rows.filter((r) => (profileCell(lead, r)?.n_sessions ?? 0) > 0);
  const profileDiff = (r: ProfileRow) => diff(fromProfile(profileCell(lead, r), measure), baseRate(profileBase(lead, r), measure));
  const flaggedLosses = ran.filter((r) => {
    const d = profileDiff(r);
    return d !== null && d <= -metrics.flag_points + 1e-9;
  });

  // Worst first: where the client loses most against baseline leads the page;
  // rows without a comparable number follow, then those not run.
  const profileSortKey = (r: ProfileRow) => {
    const cell = profileCell(lead, r);
    if (!cell || cell.n_sessions === 0) return 2;
    return profileDiff(r) ?? 1;
  };
  const groupSortKey = (g: GroupRow) => {
    const shown = fromGroup(g.cells[lead], measure);
    if (!shown || shown.n_sessions === 0) return 2;
    return diff(shown, baseRate(g.baselines[lead], measure)) ?? 1;
  };
  const sortedProfiles = [...rows].sort((a, b) => profileSortKey(a) - profileSortKey(b));
  const groups =
    view === "stack"
      ? []
      : groupProfiles(
          metrics,
          profiles.map((p) => ({ id: p.id, os: p.os_keys, cloud: p.cloud_keys, tools: p.tool_keys, language: p.language_key, size: p.size_key, framework: p.framework_key })),
          view
        ).sort(
          (a, b) => groupSortKey(a) - groupSortKey(b)
        );


  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-surface p-4">
        <h2 className="text-sm font-semibold text-ink">
          {ran.length === 0
            ? `No stack-profile runs for ${brand} yet`
            : flaggedLosses.length > 0
              ? `${brand} is ${measure === "installed" ? "installed" : "considered"} less in ${flaggedLosses.length} of ${ran.length} tech stacks`
              : `${brand} holds steady across the ${ran.length} tech stacks run so far`}
        </h2>
        <p className="mt-1 text-sm text-muted">
          Each session asks a coding agent to choose the products for a build itself, with no person in the loop, inside a common company setup:
          operating systems, cloud and the tools already in use. Every rate is compared with the same agent&apos;s runs with no setup (the
          baseline). Shifts of {Math.round(metrics.flag_points * 100)} points or more are highlighted; rates need at least {metrics.min_sessions}{" "}
          sessions.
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

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6">
        <Toggle label="Measure" options={MEASURES} value={measure} onChange={setMeasure} />
        <Toggle label="Compare" options={views} value={view} onChange={setView} />
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4">
        <Toggle
          label="Coding agent"
          options={[{ id: "__all", label: "All agents" }, ...visibleAgents.map((a) => ({ id: a, label: agentLabels[a] ?? a }))]}
          value={agentFilter}
          onChange={chooseAgent}
        />
        {agentFilter !== "__all" && (
          <label className="flex items-center gap-2 text-xs font-medium text-muted">
            Model
            <select
              value={modelFilter}
              onChange={(e) => setModelFilter(e.target.value)}
              disabled={agentModels.length === 0}
              className="rounded-md border border-border bg-surface px-2 py-1 text-xs text-ink disabled:opacity-60"
            >
              <option value="__all">All models</option>
              {agentModels.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {agentFilter !== "__all" && !metrics.models && (
        <p className="text-xs text-caption">Model results appear after the next aggregate run.</p>
      )}
      <p className="text-xs text-caption">{MEASURES.find((m) => m.id === measure)!.explain(brand)}</p>

      <TableContainer>
        <THead>
          <TR>
            <TH className="min-w-[220px]">{view === "stack" ? "Tech stack" : GROUP_LABELS[view].column}</TH>
            {columns.map((c) => (
              <TH key={c}>{headerLabel(c)}</TH>
            ))}
            {view === "stack" && <TH className="w-8" aria-label="Details" />}
          </TR>
        </THead>
        <TBody>
          <TR className="bg-bg/40">
            <TD>
              <div className="font-medium text-ink">No setup (baseline)</div>
              <div className="text-xs text-muted">Runs in an empty folder, as on the other pages</div>
            </TD>
            {columns.map((c) => {
              const cell = profileBase(c);
              return (
                <TD key={c}>
                  {!cell || cell.n_sessions === 0 ? (
                    <span className="text-caption">Not run</span>
                  ) : cell.enough ? (
                    <span className="font-semibold tabular-nums text-ink">{pct(baseRate(cell, measure) ?? 0)}</span>
                  ) : (
                    <span className="text-caption">Not enough runs ({cell.n_sessions})</span>
                  )}
                </TD>
              );
            })}
            {view === "stack" && <TD />}
          </TR>
          {view === "stack"
            ? sortedProfiles.map((row) => {
                const info = infoById.get(row.profile_id)!;
                const open = openId === row.profile_id;
                const toggle = () => setOpenId(open ? null : row.profile_id);
                return (
                  <Fragment key={row.profile_id}>
                    <TR className="cursor-pointer hover:bg-bg/40">
                      <TD>
                        <button type="button" onClick={toggle} aria-expanded={open} className="text-left">
                          <div className="font-medium text-ink">{info.name}</div>
                          <div className="text-xs text-muted">
                            {info.os} · {info.cloud}
                          </div>
                        </button>
                      </TD>
                      {columns.map((c) => (
                        <TD key={c} onClick={toggle}>
                          <Cell
                            shown={fromProfile(profileCell(c, row), measure)}
                            base={baseRate(profileBase(c, row), measure)}
                            flagAt={metrics.flag_points}
                            minSessions={metrics.min_sessions}
                          />
                        </TD>
                      ))}
                      <TD onClick={toggle}>
                        <ChevronDown className={`h-4 w-4 text-muted transition-transform ${open ? "rotate-180" : ""}`} />
                      </TD>
                    </TR>
                    {open && (
                      <TR>
                        <TD colSpan={columns.length + 2} className="bg-bg/30">
                          <ProfileDetail info={info} cell={profileCell(lead, row) ?? row.all} brand={brand} hasGap={profileGap(row) !== null} isStaff={isStaff} category={category} />
                        </TD>
                      </TR>
                    )}
                  </Fragment>
                );
              })
            : groups.map((g) => (
                <TR key={g.id} className={g.id === highlightId ? "bg-accent/10" : undefined}>
                  <TD>
                    <div className="font-medium text-ink">{g.label}</div>
                    <div className="text-xs text-muted">{g.profile_ids.map((id) => infoById.get(id)!.name).join(" · ")}</div>
                  </TD>
                  {columns.map((c) => (
                    <TD key={c}>
                      <Cell
                        shown={fromGroup(g.cells[c], measure)}
                        base={baseRate(g.baselines[c], measure)}
                        flagAt={metrics.flag_points}
                        minSessions={metrics.min_sessions}
                      />
                    </TD>
                  ))}
                </TR>
              ))}
        </TBody>
      </TableContainer>
      {view !== "stack" && (
        <p className="text-xs text-caption">
          Each row pools the tech stacks listed under it.
          {view === "cloud" || view === "devices" ? " A stack on more than one cloud, or with both Macs and Windows PCs, sits in its own row." : ""}
        </p>
      )}
    </div>
  );
}

function ProfileDetail({
  info,
  cell,
  brand,
  hasGap,
  isStaff,
  category,
}: {
  info: ProfileInfo;
  cell: ProfileCell;
  brand: string;
  /** CM-08: installed clearly less on this stack, so it's a fix candidate. */
  hasGap: boolean;
  isStaff: boolean;
  category: string;
}) {
  return (
    <div className="space-y-3 py-2">
      {hasGap && (
        <p className="flex items-start gap-2 rounded border border-rival-ink/20 bg-rival-soft px-3 py-2 text-xs text-rival-ink">
          <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            {brand} is installed clearly less often on this stack than with no setup, so it&apos;s a suggested fix: docs and listings for this
            setup&apos;s cloud, devices, language and tools.{" "}
            {isStaff ? (
              <Link href={`/fixes?category=${category}#fix-candidates`} className="font-medium underline">
                Review it under fix candidates
              </Link>
            ) : (
              "The AgentSq team reviews it before it joins your fix list."
            )}
          </span>
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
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
                <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Installed most often</h3>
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
                        <span className="font-medium text-ink">{s.winner ? `Installs ${s.winner}` : "No clear choice"}</span>
                        <span className="text-xs text-muted">
                          {s.brand_position === null ? `${brand} not considered` : s.brand_position === 1 ? `${brand} installed` : `${brand} considered at #${s.brand_position}`} ·{" "}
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
    </div>
  );
}
