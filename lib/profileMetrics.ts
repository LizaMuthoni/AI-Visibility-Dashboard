// Stack-profile metrics for the Context Manager (CM-06).
//
// For each tech-stack profile and coding agent: how often the client is
// considered and picked first, set against the same agent's runs with no
// profile (the baseline). A shift is flagged only when the cell has enough
// sessions and moves far enough from baseline to be worth acting on.
//
// Pure functions only: scripts/aggregate.ts loads the sessions and stores the
// result as the "stack_profiles" metric.

import { buildEntityMatcher, type MatchableEntity } from "./entityMatch";
import type { SessionVendor } from "./types";

/** A rate is shown only when it rests on at least this many sessions. */
export const MIN_SESSIONS = 20;
/** A shift from baseline is flagged at this size or more (0.10 = 10 points). */
export const FLAG_POINTS = 0.1;
/** Sessions kept per cell for the drill-down. */
const SAMPLE_LIMIT = 8;

export interface ProfileSessionInput {
  session_id: string;
  agent: string;
  question_id: string;
  answer_summary: string;
  vendors: SessionVendor[];
  installed?: boolean | null;
  /** null = ran with no profile (baseline). */
  stack_profile: string | null;
}

export interface ProfileEntity extends MatchableEntity {
  /** "brand", "competitor", or another category role such as "diy" (shown as other). */
  role: string;
}

export interface CellSession {
  session_id: string;
  question_id: string;
  winner: string | null;
  winner_reason: string | null;
  brand_position: number | null;
  summary: string;
}

export interface ProfileCell {
  n_sessions: number;
  /** n_sessions >= MIN_SESSIONS. */
  enough: boolean;
  brand_first_pct: number;
  brand_seen_pct: number;
  /** null until installs are measured in these sessions. */
  brand_installed_pct: number | null;
  /** Baseline rate for the same agent(s); null when the baseline has too few sessions. */
  baseline_first_pct: number | null;
  /** brand_first_pct - baseline_first_pct, when both are shown. */
  first_diff: number | null;
  /** enough, a usable baseline, and |first_diff| >= FLAG_POINTS. */
  flagged: boolean;
  /** Entities picked first most often in this cell, most first. */
  top_picks: { entity_id: string | null; name: string; role: "brand" | "competitor" | "other"; first_pct: number }[];
  sessions: CellSession[];
}

export interface ProfileRow {
  profile_id: string;
  by_agent: Record<string, ProfileCell>;
  /** Every agent pooled. */
  all: ProfileCell;
  /** Baseline pooled over only the agents that ran this profile; what `all` is compared with. */
  all_baseline: ProfileCell;
}

export interface StackProfileMetrics {
  brand_entity_id: string | null;
  brand_name: string;
  min_sessions: number;
  flag_points: number;
  /** Coding agents with at least one profile or baseline session, in registry order. */
  agents: string[];
  baseline: { by_agent: Record<string, ProfileCell>; all: ProfileCell };
  profiles: ProfileRow[];
  /** Profile sessions whose profile id isn't in the library (retired or mistyped). */
  unknown_profile_sessions: number;
}

interface Scored {
  input: ProfileSessionInput;
  winnerId: string | null;
  winnerName: string | null;
  winnerReason: string | null;
  brandPosition: number | null;
  brandSeen: boolean;
}

function scoreSession(s: ProfileSessionInput, match: (name: string) => string | null, brandId: string | null): Scored {
  const winner = s.vendors.find((v) => v.position === 1 && v.framing === "recommended") ?? null;
  const winnerId = winner ? match(winner.name) : null;
  let brandPosition: number | null = null;
  for (const v of s.vendors) {
    if (brandId && v.framing !== "negative" && match(v.name) === brandId) {
      brandPosition = brandPosition === null ? v.position : Math.min(brandPosition, v.position);
    }
  }
  return {
    input: s,
    winnerId,
    winnerName: winner?.name ?? null,
    winnerReason: winner?.reason ?? null,
    brandPosition,
    brandSeen: brandId !== null && s.vendors.some((v) => match(v.name) === brandId),
  };
}

function rate(n: number, d: number): number {
  return d > 0 ? n / d : 0;
}

function buildCell(scored: Scored[], brandId: string | null, entities: ProfileEntity[], baseline: ProfileCell | null): ProfileCell {
  const n = scored.length;
  const brandFirst = scored.filter((s) => brandId !== null && s.winnerId === brandId).length;
  const brandSeen = scored.filter((s) => s.brandSeen).length;
  const installKnown = scored.filter((s) => s.input.installed === true || s.input.installed === false);
  const brandInstalled = installKnown.filter((s) => s.input.installed === true && s.winnerId === brandId).length;

  const picks = new Map<string, { entity_id: string | null; name: string; count: number }>();
  for (const s of scored) {
    if (!s.winnerName) continue;
    const key = s.winnerId ?? `raw:${s.winnerName.toLowerCase()}`;
    const entity = s.winnerId ? entities.find((e) => e.id === s.winnerId) : undefined;
    const entry = picks.get(key) ?? { entity_id: s.winnerId, name: entity?.name ?? s.winnerName, count: 0 };
    entry.count++;
    picks.set(key, entry);
  }
  const roleOf = (id: string | null): "brand" | "competitor" | "other" => {
    const role = id ? entities.find((e) => e.id === id)?.role : undefined;
    return role === "brand" || role === "competitor" ? role : "other";
  };
  const top_picks = [...picks.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 3)
    .map((p) => ({ entity_id: p.entity_id, name: p.name, role: roleOf(p.entity_id), first_pct: rate(p.count, n) }));

  const enough = n >= MIN_SESSIONS;
  const brand_first_pct = rate(brandFirst, n);
  const baseline_first_pct = baseline && baseline.enough ? baseline.brand_first_pct : null;
  const first_diff = enough && baseline_first_pct !== null ? brand_first_pct - baseline_first_pct : null;

  // Losses first in the drill-down: those are the sessions a fix has to answer.
  const sessions = [...scored]
    .sort((a, b) => Number(a.winnerId === brandId) - Number(b.winnerId === brandId) || a.input.session_id.localeCompare(b.input.session_id))
    .slice(0, SAMPLE_LIMIT)
    .map((s) => ({
      session_id: s.input.session_id,
      question_id: s.input.question_id,
      winner: s.winnerName,
      winner_reason: s.winnerReason,
      brand_position: s.brandPosition,
      summary: s.input.answer_summary,
    }));

  return {
    n_sessions: n,
    enough,
    brand_first_pct,
    brand_seen_pct: rate(brandSeen, n),
    brand_installed_pct: installKnown.length > 0 ? rate(brandInstalled, installKnown.length) : null,
    baseline_first_pct,
    first_diff,
    flagged: first_diff !== null && Math.abs(first_diff) >= FLAG_POINTS - 1e-9,
    top_picks,
    sessions,
  };
}

export function computeStackProfileMetrics(args: {
  sessions: ProfileSessionInput[];
  entities: ProfileEntity[];
  /** Profile ids in display order (the library's active profiles). */
  profileIds: string[];
  /** Coding-agent ids in display order; agents with no sessions are left out. */
  agentOrder: string[];
}): StackProfileMetrics {
  const brand = args.entities.find((e) => e.role === "brand") ?? null;
  const brandId = brand?.id ?? null;
  const match = buildEntityMatcher(args.entities);
  const scored = args.sessions.map((s) => scoreSession(s, match, brandId));
  const known = new Set(args.profileIds);

  const present = new Set(args.sessions.map((s) => s.agent));
  const agents = args.agentOrder.filter((a) => present.has(a));
  const isBaseline = (s: Scored) => s.input.stack_profile === null;

  const baselineAll = buildCell(scored.filter(isBaseline), brandId, args.entities, null);
  const baselineByAgent: Record<string, ProfileCell> = {};
  for (const agent of agents) {
    baselineByAgent[agent] = buildCell(scored.filter((s) => isBaseline(s) && s.input.agent === agent), brandId, args.entities, null);
  }

  const profiles = args.profileIds.map((profileId) => {
    const inProfile = scored.filter((s) => s.input.stack_profile === profileId);
    const by_agent: Record<string, ProfileCell> = {};
    for (const agent of agents) {
      by_agent[agent] = buildCell(inProfile.filter((s) => s.input.agent === agent), brandId, args.entities, baselineByAgent[agent]);
    }
    // Pooled baseline only over the agents that actually ran this profile, so
    // a profile run on Codex alone isn't compared with a Claude-heavy baseline.
    const profileAgents = new Set(inProfile.map((s) => s.input.agent));
    const pooledBaseline = buildCell(scored.filter((s) => isBaseline(s) && profileAgents.has(s.input.agent)), brandId, args.entities, null);
    return { profile_id: profileId, by_agent, all: buildCell(inProfile, brandId, args.entities, pooledBaseline), all_baseline: pooledBaseline };
  });

  return {
    brand_entity_id: brandId,
    brand_name: brand?.name ?? "",
    min_sessions: MIN_SESSIONS,
    flag_points: FLAG_POINTS,
    agents,
    baseline: { by_agent: baselineByAgent, all: baselineAll },
    profiles,
    unknown_profile_sessions: args.sessions.filter((s) => s.stack_profile !== null && !known.has(s.stack_profile)).length,
  };
}
