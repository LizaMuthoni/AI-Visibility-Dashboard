// Fix candidates from tech-stack gaps (CM-08).
//
// Where the client is installed clearly less often under one tech-stack
// profile than the same agents with no profile (for example, rarely chosen
// by agents working in an Azure project), the gap becomes a fix candidate
// with that evidence: what the setup is, who is installed instead and why,
// and the sessions behind it. What to publish follows from the setup: docs
// and a Marketplace listing for its cloud, install steps for its devices, a
// quick start for its language, and guides for the tools it already runs.
//
// The candidates join the category's other fix candidates (lib/opportunities.ts)
// for review on the Fixes page, and a reviewed one is promoted into the fix
// list with scripts/generate-fixes.ts like any other.
//
// Pure functions only: scripts/aggregate.ts merges them into "fix_candidates"
// after computing "stack_profiles".

import { confidenceFor, type FixCandidate, type FixCandidates } from "./opportunities";
import { FLAG_POINTS, type ProfileCell, type ProfileRow, type StackProfileMetrics } from "./profileMetrics";
import { describeProfile, type ProfileCloud, type ProfileOs, type StackProfile } from "./stackProfiles";

export const PROFILE_GAP_PREFIX = "profile_gap:";

const CLOUD_ASK: Record<ProfileCloud, string> = {
  aws: "an AWS deployment guide with a CloudFormation or Terraform example, and an AWS Marketplace listing",
  azure: "Azure setup docs with a Bicep or Terraform example, and an Azure Marketplace listing",
  gcp: "a Google Cloud deployment guide with a Terraform example, and a Google Cloud Marketplace listing",
};
const OS_ASK: Record<ProfileOs, string> = {
  windows: "Windows install steps (PowerShell and winget)",
  macos: "macOS install steps (Homebrew)",
  linux: "Linux install steps (package manager and a Docker image)",
};

export interface ProfileGap {
  /** "__all" when the pooled agents drop, else the agent whose drop is largest. */
  agent: string;
  cell: ProfileCell;
  /** Other agents that also drop in this profile. */
  alsoAgents: string[];
}

const drops = (c: ProfileCell | undefined): c is ProfileCell => !!c && c.flagged && c.first_diff !== null && c.first_diff <= -FLAG_POINTS + 1e-9;

/** The gap in one profile row, if the client is installed clearly less often
 *  than with no profile: pooled over all agents first, else for one agent. */
export function profileGap(row: ProfileRow): ProfileGap | null {
  const agentDrops = Object.entries(row.by_agent)
    .filter(([, c]) => drops(c))
    .sort(([, a], [, b]) => a.first_diff! - b.first_diff!);
  if (drops(row.all)) return { agent: "__all", cell: row.all, alsoAgents: agentDrops.map(([a]) => a) };
  if (agentDrops.length === 0) return null;
  const [[agent, cell], ...rest] = agentDrops;
  return { agent, cell, alsoAgents: rest.map(([a]) => a) };
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

function list(items: string[]): string {
  return items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

export function profileGapCandidates(input: {
  metrics: StackProfileMetrics;
  profiles: StackProfile[];
  agentLabels: Record<string, string>;
  /** Sessions in the whole study (main and profile runs), for the candidate's impact. */
  totalSessions: number;
}): Omit<FixCandidate, "covered_by_fix">[] {
  const brand = input.metrics.brand_name || "your product";
  const out: Omit<FixCandidate, "covered_by_fix">[] = [];
  for (const row of input.metrics.profiles) {
    const profile = input.profiles.find((p) => p.id === row.profile_id);
    const gap = profileGap(row);
    if (!profile || !gap) continue;
    const { cell } = gap;
    const d = describeProfile(profile);
    const n = cell.n_sessions;
    const lost = n - Math.round(cell.brand_first_pct * n);
    const who = gap.agent === "__all" ? "Coding agents" : (input.agentLabels[gap.agent] ?? gap.agent);
    const winners = cell.top_picks
      .filter((p) => p.role !== "brand")
      .map((p) => ({ name: p.name, count: Math.round(p.first_pct * n) }))
      .filter((w) => w.count > 0);
    const reasons = [...new Set(cell.sessions.filter((s) => s.winner && s.winner_reason).map((s) => `${s.winner}: ${s.winner_reason}`))].slice(0, 3);
    const asks = [
      CLOUD_ASK[profile.cloud[0]],
      OS_ASK[profile.os[0]],
      `a ${d.language} quick start that starts with the install line`,
      ...(d.tools.length > 0 ? [`integration guides for ${list(d.tools.slice(0, 3))}`] : []),
    ];
    const also = gap.alsoAgents.filter((a) => a !== gap.agent).map((a) => input.agentLabels[a] ?? a);

    out.push({
      id: `${PROFILE_GAP_PREFIX}${profile.id}`,
      type: "profile_gap",
      title: `Get ${brand} installed on ${profile.name} stacks`,
      action: `When the project is a ${profile.name} setup (${d.os}; ${d.cloud}; ${d.language}; ${d.tools.join(", ")}), agents install ${brand} less often${
        winners.length > 0 ? ` and choose ${list(winners.slice(0, 2).map((w) => w.name))} instead` : ""
      }. Publish what an agent working in this setup looks for: ${asks.join("; ")}.`,
      why: `${who} installed ${brand} in ${pct(cell.brand_first_pct)} of ${n} sessions on this stack, ${Math.round(Math.abs(cell.first_diff!) * 100)} points below the same agents with no setup (${pct(cell.baseline_first_pct!)})${
        also.length === 0 ? "" : gap.agent === "__all" ? `; the drop shows in ${list(also)}` : `; ${list(also)} also drop${also.length === 1 ? "s" : ""}`
      }.`,
      surface_tag: "yours",
      vertical: null,
      question_ids: [...new Set(cell.sessions.map((s) => s.question_id))].sort(),
      uplift_estimate: `${lost} of ${n} sessions on this stack installed something else`,
      evidence: {
        n_sessions: n,
        n_failed: lost,
        session_ids: cell.sessions.filter((s) => s.brand_position !== 1).map((s) => s.session_id),
        urls: [],
        winners,
        reasons,
      },
      confidence: confidenceFor(lost, n),
      impact: input.totalSessions > 0 ? n / input.totalSessions : 0,
    });
  }
  return out;
}

/** The stored candidates with this run's profile gaps in place of the last
 *  run's, re-ranked the way generateFixCandidates ranks. A gap already in the
 *  fix list (same title) is marked covered. */
export function mergeProfileGaps(
  stored: FixCandidates,
  gaps: Omit<FixCandidate, "covered_by_fix">[],
  fixes: { rank: number; title: string }[]
): FixCandidates {
  const covered = (title: string) => {
    const fix = fixes.find((f) => f.title.trim().toLowerCase() === title.trim().toLowerCase());
    return fix ? { rank: fix.rank, title: fix.title } : null;
  };
  const candidates = [
    ...stored.candidates.filter((c) => !c.id.startsWith(PROFILE_GAP_PREFIX)),
    ...gaps.map((g) => ({ ...g, covered_by_fix: covered(g.title) })),
  ].sort((a, b) => b.impact * b.confidence.score - a.impact * a.confidence.score || b.evidence.n_failed - a.evidence.n_failed || a.id.localeCompare(b.id));
  return { ...stored, candidates };
}
