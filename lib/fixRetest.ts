/** Per-fix retests (T-04): measure the questions a fix affects before and
 *  after the change went live, and judge whether the difference is real.
 *
 *  Pure functions only - lib/supabase.ts loads the sessions and stores the
 *  results. The baseline is snapshotted per session when the retest starts
 *  because every sync replaces a category's sessions, so the "before" data
 *  may be gone by the time the retest is compared. */
import { configDifferences, scopeMetrics, type RepeatSpread, type RunScopeMetrics } from "./run-metrics";

/** One measured session, reduced to what the comparison needs. */
export interface SessionOutcome {
  session_id: string;
  question_id: string;
  vertical: string;
  repeat_index: number;
  asked_at: string;
  seen: boolean;
  first: boolean;
}

/** One side (before or after) of a retest, as stored on the retest row. */
export interface RetestMeasurement {
  run_id: string;
  is_legacy: boolean;
  config: Record<string, unknown>;
  measured_from: string;
  measured_to: string;
  /** The run's control questions and their brand-seen mean, when the run
   *  had a control set - used to tell a fix's effect apart from drift that
   *  moved every question. */
  control: { set_name: string; question_ids: string[]; brand_seen_mean: number } | null;
  outcomes: SessionOutcome[];
}

export interface CandidateSession {
  session_id: string;
  question_id: string;
  vertical: string;
  repeat_index: number;
  run_id: string | null;
  asked_at: string;
}

/** Picks the sessions that measure the fix's questions on one side of the
 *  moment the change went live: the run with the most recent such session
 *  wins, so a retest uses the latest evidence, whether it came from a
 *  scheduled run or an on-demand rerun. Sessions are split by their own
 *  asked_at, not the run's start, because the legacy run spans many dates. */
export function pickMeasurementSessions(
  sessions: CandidateSession[],
  questionIds: string[],
  liveAt: string,
  side: "before" | "after"
): { run_id: string; sessions: CandidateSession[] } | null {
  const live = Date.parse(liveAt);
  const scope = new Set(questionIds);
  const byRun = new Map<string, CandidateSession[]>();
  for (const session of sessions) {
    if (!session.run_id) continue;
    if (scope.size > 0 && !scope.has(session.question_id)) continue;
    const asked = Date.parse(session.asked_at);
    if (!Number.isFinite(asked)) continue;
    if (side === "before" ? asked >= live : asked < live) continue;
    const rows = byRun.get(session.run_id) ?? [];
    rows.push(session);
    byRun.set(session.run_id, rows);
  }
  let best: { run_id: string; sessions: CandidateSession[]; latest: number } | null = null;
  for (const [runId, rows] of byRun) {
    const latest = Math.max(...rows.map((row) => Date.parse(row.asked_at)));
    if (!best || latest > best.latest) best = { run_id: runId, sessions: rows, latest };
  }
  return best ? { run_id: best.run_id, sessions: best.sessions } : null;
}

export function measureScope(key: string, outcomes: SessionOutcome[]): RunScopeMetrics {
  const visibility = new Map(outcomes.map((o) => [o.session_id, { seen: o.seen, first: o.first }]));
  return scopeMetrics(key, outcomes, visibility);
}

/** A change smaller than this is never reported as real, however tight the
 *  repeats are - a few points either way is within normal agent variance. */
export const MIN_MATERIAL_CHANGE = 0.05;

export type RetestVerdict = "improved" | "no_change" | "regressed";

export interface QuestionComparison {
  question_id: string;
  vertical: string;
  baseline: RunScopeMetrics;
  retest: RunScopeMetrics;
  brand_seen_delta: number | null;
}

export interface RetestComparison {
  question_ids: string[];
  baseline_only_question_ids: string[];
  retest_only_question_ids: string[];
  baseline: RunScopeMetrics;
  retest: RunScopeMetrics;
  brand_seen_delta: number;
  first_pick_delta: number | null;
  control_delta: number | null;
  effect: number;
  threshold: number;
  result: RetestVerdict;
  reason: string;
  conditions_changed: string[];
  config_differences: Array<{ key: string; baseline: unknown; compared: unknown }>;
  questions: QuestionComparison[];
}

function halfRange(spread: RepeatSpread): number {
  if (spread.n < 2 || spread.min === null || spread.max === null) return 0;
  return (spread.max - spread.min) / 2;
}

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function signedPoints(value: number): string {
  const points = value * 100;
  return `${points >= 0 ? "+" : ""}${points.toFixed(1)} pts`;
}

/** How far apart two brand-seen rates can be by chance alone: the 95%
 *  margin of a two-proportion test (pooled), never less than one session
 *  flipping. Sessions on the same question aren't fully independent, so
 *  this is a floor on the noise, not a guarantee. */
export function samplingMargin(seenBefore: number, nBefore: number, seenAfter: number, nAfter: number): number {
  const pooled = (seenBefore + seenAfter) / (nBefore + nAfter);
  const standardError = Math.sqrt(pooled * (1 - pooled) * (1 / nBefore + 1 / nAfter));
  return Math.max(1.96 * standardError, 1 / Math.min(nBefore, nAfter));
}

/** Compares the fix's questions before and after, like for like: only
 *  questions measured on both sides count. The verdict needs the change to
 *  clear every source of noise at once - the repeat spread on either side,
 *  the sampling margin for this many sessions, and MIN_MATERIAL_CHANGE -
 *  after taking out whatever the control questions moved by. */
export function compareMeasurements(baseline: RetestMeasurement, retest: RetestMeasurement): RetestComparison {
  const baselineQuestions = new Set(baseline.outcomes.map((o) => o.question_id));
  const retestQuestions = new Set(retest.outcomes.map((o) => o.question_id));
  const common = [...baselineQuestions].filter((id) => retestQuestions.has(id)).sort();
  if (common.length === 0) {
    throw new Error("The retest didn't measure any of the questions in the baseline, so there is nothing to compare.");
  }
  const inCommon = (o: SessionOutcome) => common.includes(o.question_id);
  const before = baseline.outcomes.filter(inCommon);
  const after = retest.outcomes.filter(inCommon);
  const baselineScope = measureScope("baseline", before);
  const retestScope = measureScope("retest", after);

  const brandSeenDelta = (retestScope.brand_seen.mean ?? 0) - (baselineScope.brand_seen.mean ?? 0);
  const firstPickDelta =
    baselineScope.first_pick.mean === null || retestScope.first_pick.mean === null
      ? null
      : retestScope.first_pick.mean - baselineScope.first_pick.mean;

  const sameControl =
    baseline.control !== null &&
    retest.control !== null &&
    baseline.control.set_name === retest.control.set_name &&
    JSON.stringify([...baseline.control.question_ids].sort()) === JSON.stringify([...retest.control.question_ids].sort());
  const controlDelta = sameControl ? retest.control!.brand_seen_mean - baseline.control!.brand_seen_mean : null;
  const effect = brandSeenDelta - (controlDelta ?? 0);

  const threshold = Math.max(
    MIN_MATERIAL_CHANGE,
    halfRange(baselineScope.brand_seen),
    halfRange(retestScope.brand_seen),
    samplingMargin(before.filter((o) => o.seen).length, before.length, after.filter((o) => o.seen).length, after.length)
  );
  const result: RetestVerdict = effect > threshold ? "improved" : effect < -threshold ? "regressed" : "no_change";

  const configDiffs = baseline.is_legacy || retest.is_legacy ? [] : configDifferences(baseline.config, retest.config);
  const conditionsChanged: string[] = [];
  if (baseline.is_legacy) conditionsChanged.push("The baseline comes from hand-run legacy sessions, not a recorded run.");
  if (retest.is_legacy) conditionsChanged.push("The retest comes from hand-run legacy sessions, not a recorded run.");
  if (configDiffs.length > 0) {
    conditionsChanged.push(`Run settings changed between the two runs: ${configDiffs.map((d) => d.key).join(", ")}.`);
  }
  const baselineOnly = [...baselineQuestions].filter((id) => !retestQuestions.has(id)).sort();
  const retestOnly = [...retestQuestions].filter((id) => !baselineQuestions.has(id)).sort();
  if (baselineOnly.length > 0) {
    conditionsChanged.push(`${baselineOnly.length} baseline question(s) weren't retested and are left out of the comparison.`);
  }
  if (!sameControl && (baseline.control || retest.control)) {
    conditionsChanged.push("Only one side had the control questions, so drift across all questions can't be ruled out.");
  }

  const movement = `Brand seen went from ${pct(baselineScope.brand_seen.mean ?? 0)} to ${pct(retestScope.brand_seen.mean ?? 0)} (${signedPoints(brandSeenDelta)})`;
  const controlNote = controlDelta === null ? "" : `; the control questions moved ${signedPoints(controlDelta)}, leaving ${signedPoints(effect)} for this fix`;
  const reason =
    result === "no_change"
      ? `${movement}${controlNote}. That's within the ${signedPoints(threshold).replace("+", "±")} noise for this sample, so it isn't a material change.`
      : `${movement}${controlNote}, beyond the ${signedPoints(threshold).replace("+", "±")} noise for this sample.`;

  const questions: QuestionComparison[] = common.map((id) => {
    const b = measureScope(id, before.filter((o) => o.question_id === id));
    const r = measureScope(id, after.filter((o) => o.question_id === id));
    return {
      question_id: id,
      vertical: before.find((o) => o.question_id === id)!.vertical,
      baseline: b,
      retest: r,
      brand_seen_delta: b.brand_seen.mean === null || r.brand_seen.mean === null ? null : r.brand_seen.mean - b.brand_seen.mean,
    };
  });

  return {
    question_ids: common,
    baseline_only_question_ids: baselineOnly,
    retest_only_question_ids: retestOnly,
    baseline: baselineScope,
    retest: retestScope,
    brand_seen_delta: brandSeenDelta,
    first_pick_delta: firstPickDelta,
    control_delta: controlDelta,
    effect,
    threshold,
    result,
    reason,
    conditions_changed: conditionsChanged,
    config_differences: configDiffs,
    questions,
  };
}
