/** Retest safeguards (IMP-06): a retest is only a result when the "after"
 *  side is genuinely new data, measured once the change has had time to
 *  reach coding agents and search.
 *
 *  Testing T-05 (4 Dec) found a baseline and a retest that both showed 72.8%
 *  and were both dated 2 Nov: the same data compared with itself, which read
 *  as "no change". These checks catch that before a result is recorded, and
 *  mark retests already stored that way.
 *
 *  Pure functions only - lib/supabase.ts applies them when starting and
 *  comparing, and the fix panel, fix list and Analytics when showing results. */

/** Hours after a change goes live before agents and search are expected to see it. */
export const SETTLE_HOURS = 24;

const HOUR = 3_600_000;

export interface RetestCheckInput {
  change_live_at: string | null;
  baseline_computed_at: string | null;
  retest_computed_at: string | null;
  baseline_run_id: string | null;
  retest_run_id: string | null;
  /** When the after side's first session ran; falls back to retest_computed_at. */
  retest_measured_from?: string | null;
  /** Per-session ids, when the retest stored them (retests since T-04). */
  baseline_session_ids?: string[] | null;
  retest_session_ids?: string[] | null;
}

export interface RetestCheck {
  /** False when the after side isn't new data, so the result must not be reported. */
  reportable: boolean;
  /** Why it isn't a result. */
  problems: string[];
  /** Reportable, but read with care. */
  warnings: string[];
}

function time(value: string | null | undefined): number | null {
  if (!value) return null;
  const t = Date.parse(value);
  return Number.isFinite(t) ? t : null;
}

/** "3 minutes", "5 hours", "2 days". */
export function describeGap(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"}`;
}

function day(value: string): string {
  return new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** Shown before a retest starts: null when the change has been live long enough. */
export function startWarning(changeLiveAt: string | null, now: Date = new Date()): string | null {
  const live = time(changeLiveAt);
  if (live === null) return null;
  const since = now.getTime() - live;
  if (since >= SETTLE_HOURS * HOUR) return null;
  const ready = new Date(live + SETTLE_HOURS * HOUR);
  return since < 0
    ? `The change isn't live yet (it goes live ${day(changeLiveAt!)}). A retest now would measure the old version.`
    : `The change went live ${describeGap(since)} ago. Coding agents and search may not have picked it up yet, so a retest now will likely show no change. Waiting until ${day(ready.toISOString())} gives a fairer result.`;
}

export function checkRetest(r: RetestCheckInput): RetestCheck {
  const problems: string[] = [];
  const warnings: string[] = [];
  const after = time(r.retest_computed_at);
  if (after === null) return { reportable: true, problems, warnings };

  if (r.baseline_run_id && r.retest_run_id && r.baseline_run_id === r.retest_run_id) {
    problems.push(`Before and after come from the same run (${r.baseline_run_id.slice(0, 12)}), so this compares the run with itself.`);
  }

  const baselineIds = new Set(r.baseline_session_ids ?? []);
  const reused = (r.retest_session_ids ?? []).filter((id) => baselineIds.has(id)).length;
  if (reused > 0) {
    problems.push(`The after side reuses ${reused} of the baseline's ${baselineIds.size} sessions, so it isn't new evidence.`);
  }

  // Older retests compare category-wide snapshots with no run ids: a snapshot
  // taken soon after the baseline has had no new run in between.
  const before = time(r.baseline_computed_at);
  if (!r.baseline_run_id && !r.retest_run_id && before !== null) {
    const gap = after - before;
    if (gap <= 0) {
      problems.push(`Before and after are the same snapshot (${day(r.baseline_computed_at!)}), so this compares the data with itself.`);
    } else if (gap < SETTLE_HOURS * HOUR) {
      problems.push(`The after snapshot was taken ${describeGap(gap)} after the baseline, too soon for a new run, so both sides are likely the same data.`);
    }
  }

  const live = time(r.change_live_at);
  const afterFrom = time(r.retest_measured_from) ?? after;
  if (live !== null && problems.length === 0) {
    const since = afterFrom - live;
    if (since >= 0 && since < SETTLE_HOURS * HOUR) {
      warnings.push(`The after run started ${describeGap(since)} after the change went live; agents and search may not have picked it up yet.`);
    }
  }

  return { reportable: problems.length === 0, problems, warnings };
}
