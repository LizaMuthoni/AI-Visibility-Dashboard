// Everything the admin Overview page shows, across all clients. The builders at the top are
// pure (rows in, rows out) so they can be tested without a database; loadAdminOverview() at
// the bottom reads the rows from Supabase and feeds them in.

import { getAgentTier } from "./agents";
import { pct } from "./format";
import { ACTIVATION_DONE } from "./clientHealth";
import { estimateActionCostUsd, estimateSessionCostUsd } from "./costEstimates";
import { loadUsage, type Usage } from "./usage";

export interface RawCategory {
  slug: string;
  brand: string;
  is_demo: boolean;
}
export interface RawAccount {
  category: string;
  status: "active" | "suspended" | "canceled";
}
export interface RawSession {
  category: string;
  agent: string;
}
export interface RawRun {
  category: string;
  started_at: string;
}
export interface RawFixStatus {
  category: string;
  status: string;
  change_state: string | null;
  owner_id: string | null;
}
export interface RawActivation {
  category: string;
  status: string;
  urgency: string | null;
  owner_id: string | null;
  created_at: string;
  resolved_at: string | null;
}
export interface RawAction {
  category: string;
  action_type: string;
  state: string;
}
/** The overview cache stores shares as fractions between 0 and 1. */
export interface RawOverviewMetrics {
  category: string;
  brand_first_pct: number | null;
  brand_seen_pct: number | null;
  n_sessions: number | null;
  pct_reads_not_brand: number | null;
}
export interface RawFixCount {
  category: string;
}
export interface RawTeamMember {
  id: string;
  name: string;
}

// ---------------------------------------------------------------------------
// ADM-01 All-clients table
// ---------------------------------------------------------------------------

export interface ClientRow {
  category: string;
  brand: string;
  isDemo: boolean;
  /** "no login" when the client has no account yet. */
  status: "active" | "suspended" | "canceled" | "no login";
  sessions: number;
  lastRunAt: string | null;
  fixesTotal: number;
  fixesOpen: number;
  fixesDone: number;
}

const isOpenFix = (status: string) => status === "open" || status === "in_progress";

export function buildClientRows(input: {
  categories: RawCategory[];
  accounts: RawAccount[];
  sessions: RawSession[];
  runs: RawRun[];
  fixes: RawFixCount[];
  fixStatuses: RawFixStatus[];
}): ClientRow[] {
  const account = new Map(input.accounts.map((a) => [a.category, a.status]));
  const sessionCount = new Map<string, number>();
  for (const s of input.sessions) sessionCount.set(s.category, (sessionCount.get(s.category) ?? 0) + 1);
  const lastRun = new Map<string, string>();
  for (const r of input.runs) {
    const prev = lastRun.get(r.category);
    if (!prev || r.started_at > prev) lastRun.set(r.category, r.started_at);
  }
  const fixTotal = new Map<string, number>();
  for (const f of input.fixes) fixTotal.set(f.category, (fixTotal.get(f.category) ?? 0) + 1);
  const done = new Map<string, number>();
  for (const s of input.fixStatuses) {
    if (s.status === "done") done.set(s.category, (done.get(s.category) ?? 0) + 1);
  }
  return input.categories.map((c) => {
    const total = fixTotal.get(c.slug) ?? 0;
    const doneN = done.get(c.slug) ?? 0;
    const ignored = input.fixStatuses.filter((s) => s.category === c.slug && s.status === "ignored").length;
    return {
      category: c.slug,
      brand: c.brand,
      isDemo: c.is_demo,
      status: account.get(c.slug) ?? "no login",
      sessions: sessionCount.get(c.slug) ?? 0,
      lastRunAt: lastRun.get(c.slug) ?? null,
      fixesTotal: total,
      fixesOpen: Math.max(0, total - doneN - ignored),
      fixesDone: doneN,
    };
  });
}

// ---------------------------------------------------------------------------
// ADM-06 Fix pipeline across all clients
// ---------------------------------------------------------------------------

export interface PipelineRow {
  category: string;
  brand: string;
  notStarted: number;
  inProgress: number;
  draftReturned: number;
  implemented: number;
  done: number;
  ignored: number;
}

export function buildFixPipeline(input: {
  categories: RawCategory[];
  fixes: RawFixCount[];
  fixStatuses: RawFixStatus[];
}): PipelineRow[] {
  return input.categories.map((c) => {
    const total = input.fixes.filter((f) => f.category === c.slug).length;
    const rows = input.fixStatuses.filter((s) => s.category === c.slug);
    const inProgress = rows.filter((s) => s.status === "in_progress" && s.change_state !== "draft_returned" && s.change_state !== "implemented").length;
    const draftReturned = rows.filter((s) => s.status !== "done" && s.change_state === "draft_returned").length;
    const implemented = rows.filter((s) => s.status !== "done" && s.change_state === "implemented").length;
    const done = rows.filter((s) => s.status === "done").length;
    const ignored = rows.filter((s) => s.status === "ignored").length;
    const started = inProgress + draftReturned + implemented + done + ignored;
    return {
      category: c.slug,
      brand: c.brand,
      notStarted: Math.max(0, total - started),
      inProgress,
      draftReturned,
      implemented,
      done,
      ignored,
    };
  });
}

// ---------------------------------------------------------------------------
// ADM-07 Activation team workload
// ---------------------------------------------------------------------------

export interface WorkloadRow {
  ownerId: string | null;
  owner: string;
  open: number;
  urgent: number;
  resolved: number;
  oldestOpenAt: string | null;
}

export function buildWorkload(requests: RawActivation[], team: RawTeamMember[]): WorkloadRow[] {
  const name = new Map(team.map((t) => [t.id, t.name]));
  const byOwner = new Map<string | null, WorkloadRow>();
  for (const r of requests) {
    const key = r.owner_id ?? null;
    let row = byOwner.get(key);
    if (!row) {
      row = { ownerId: key, owner: key ? name.get(key) ?? "Unknown member" : "Unassigned", open: 0, urgent: 0, resolved: 0, oldestOpenAt: null };
      byOwner.set(key, row);
    }
    if (ACTIVATION_DONE.has(r.status)) {
      row.resolved += 1;
    } else {
      row.open += 1;
      if (r.urgency === "high" || r.urgency === "urgent") row.urgent += 1;
      if (!row.oldestOpenAt || r.created_at < row.oldestOpenAt) row.oldestOpenAt = r.created_at;
    }
  }
  return [...byOwner.values()].sort((a, b) => b.open - a.open || a.owner.localeCompare(b.owner));
}

// ---------------------------------------------------------------------------
// ADM-09 AI and run spend per client (estimated, see lib/costEstimates.ts)
// ---------------------------------------------------------------------------

export interface SpendRow {
  category: string;
  brand: string;
  codingSessions: number;
  modelSessions: number;
  studyUsd: number;
  aiActions: number;
  actionUsd: number;
  totalUsd: number;
}

export function buildSpend(input: { categories: RawCategory[]; sessions: RawSession[]; actions: RawAction[] }): SpendRow[] {
  return input.categories.map((c) => {
    let coding = 0;
    let model = 0;
    for (const s of input.sessions) {
      if (s.category !== c.slug) continue;
      if (getAgentTier(s.agent) === "coding-agent") coding += 1;
      else model += 1;
    }
    let aiActions = 0;
    let actionUsd = 0;
    for (const a of input.actions) {
      if (a.category !== c.slug || a.state !== "succeeded") continue;
      const unit = estimateActionCostUsd(a.action_type);
      if (unit > 0) {
        aiActions += 1;
        actionUsd += unit;
      }
    }
    const studyUsd = estimateSessionCostUsd("coding-agent", coding) + estimateSessionCostUsd("model", model);
    return {
      category: c.slug,
      brand: c.brand,
      codingSessions: coding,
      modelSessions: model,
      studyUsd,
      aiActions,
      actionUsd,
      totalUsd: studyUsd + actionUsd,
    };
  });
}

// ---------------------------------------------------------------------------
// ADM-11 Results per client for sales
// ---------------------------------------------------------------------------

export interface SalesRow {
  category: string;
  brand: string;
  isDemo: boolean;
  sessions: number;
  /** Share of sessions where the brand was named, or null when there is no study yet. */
  seenPct: number | null;
  /** Share of sessions where the brand was the recommended first choice. */
  installedPct: number | null;
  /** Share of sessions where the agent read pages that were not the brand's. */
  readsNotBrandPct: number | null;
  /** One sentence a salesperson can say out loud. */
  headline: string;
}

export function buildSalesRows(categories: RawCategory[], metrics: RawOverviewMetrics[]): SalesRow[] {
  const byCat = new Map(metrics.map((m) => [m.category, m]));
  return categories
    .map((c) => {
      const m = byCat.get(c.slug);
      const sessions = m?.n_sessions ?? 0;
      const seen = m?.brand_seen_pct ?? null;
      const first = m?.brand_first_pct ?? null;
      let headline = "No study run yet.";
      if (sessions > 0 && seen != null && first != null) {
        headline = `Agents named ${c.brand} in ${pct(seen)} of ${sessions} sessions and chose it first in ${pct(first)}.`;
      }
      return {
        category: c.slug,
        brand: c.brand,
        isDemo: c.is_demo,
        sessions,
        seenPct: seen,
        installedPct: first,
        readsNotBrandPct: m?.pct_reads_not_brand ?? null,
        headline,
      };
    })
    .sort((a, b) => (b.sessions > 0 ? 1 : 0) - (a.sessions > 0 ? 1 : 0) || a.brand.localeCompare(b.brand));
}

// ---------------------------------------------------------------------------
// Loader
// ---------------------------------------------------------------------------

export interface AdminOverview {
  generatedAt: string;
  clients: ClientRow[];
  pipeline: PipelineRow[];
  workload: WorkloadRow[];
  spend: SpendRow[];
  sales: SalesRow[];
  usage: Usage;
}

export async function loadAdminOverview(): Promise<AdminOverview> {
  const { supabase, fetchAllRows } = await import("./supabase");
  const { listCategories } = await import("./metrics");
  const { listClientAccounts } = await import("./auth/provisioning");

  const [categories, accounts] = await Promise.all([listCategories(), listClientAccounts()]);
  const read = async <T>(label: string, q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> => {
    const { data, error } = await q;
    if (error) throw new Error(`Failed to load ${label}: ${error.message}`);
    return (data ?? []) as T[];
  };

  const [sessions, runs, fixes, fixStatuses, activations, actions, team, cache] = await Promise.all([
    fetchAllRows<RawSession>((from, to) => supabase.from("sessions").select("category, agent").range(from, to)),
    fetchAllRows<RawRun>((from, to) => supabase.from("runs").select("category, started_at").range(from, to)),
    fetchAllRows<RawFixCount>((from, to) => supabase.from("fixes").select("category").range(from, to)),
    read<RawFixStatus>("fix statuses", supabase.from("fix_status").select("category, status, change_state, owner_id")),
    read<RawActivation>(
      "activation requests",
      supabase.from("activation_requests").select("category, status, urgency, owner_id, created_at, resolved_at")
    ),
    fetchAllRows<RawAction>((from, to) => supabase.from("action_requests").select("category, action_type, state").range(from, to)),
    read<RawTeamMember>("team members", supabase.from("team_members").select("id, name")),
    read<{ category: string; value_json: string }>(
      "overview metrics",
      supabase.from("metrics_cache").select("category, value_json").eq("key", "overview")
    ),
  ]);

  const metrics: RawOverviewMetrics[] = [];
  for (const row of cache) {
    try {
      const v = JSON.parse(row.value_json) as Partial<RawOverviewMetrics>;
      metrics.push({
        category: row.category,
        brand_first_pct: v.brand_first_pct ?? null,
        brand_seen_pct: v.brand_seen_pct ?? null,
        n_sessions: v.n_sessions ?? null,
        pct_reads_not_brand: v.pct_reads_not_brand ?? null,
      });
    } catch {
      // A cache row that does not parse is skipped; that client shows "No study run yet".
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    clients: buildClientRows({ categories, accounts, sessions, runs, fixes, fixStatuses }),
    pipeline: buildFixPipeline({ categories, fixes, fixStatuses }),
    workload: buildWorkload(activations, team),
    spend: buildSpend({ categories, sessions, actions }),
    sales: buildSalesRows(categories, metrics),
    usage: await loadUsage(categories),
  };
}
