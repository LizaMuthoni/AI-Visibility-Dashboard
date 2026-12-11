// T-40: "What changed while you were away". Pure helpers; the card reads the study's
// snapshots (one per study run) and compares the newest with the newest one taken
// before the person's previous visit. The last-visit times live in the browser.

export interface Snapshot {
  computed_at: string;
  n_sessions: number;
  brand_first_pct: number; // 0..1
  brand_seen_pct: number; // 0..1
  n_sites_read: number;
}

export interface VisitTimes {
  /** When they were here before this visit (null on the first visit). */
  previous: string | null;
  /** The latest time they were seen. */
  lastSeen: string | null;
}

/** Visits more than `gapMs` apart count as separate visits, so a reload does not
 *  wipe what changed since the last real visit. */
export function visitWindow(stored: VisitTimes, now: Date, gapMs = 30 * 60 * 1000): VisitTimes {
  const nowIso = now.toISOString();
  if (!stored.lastSeen) return { previous: null, lastSeen: nowIso };
  const gap = now.getTime() - new Date(stored.lastSeen).getTime();
  if (gap > gapMs) return { previous: stored.lastSeen, lastSeen: nowIso };
  return { previous: stored.previous, lastSeen: nowIso };
}

export interface Changes {
  since: string;
  runAt: string;
  installedFrom: number; // whole percent
  installedTo: number;
  installedDelta: number; // percentage points
  sessionsAdded: number;
  sitesAdded: number;
}

/** What moved between the last snapshot before `since` and the newest one.
 *  Null when there is no baseline, no new run, or nothing moved. */
export function changesSince(snapshots: Snapshot[], since: string | null): Changes | null {
  if (!since || snapshots.length < 2) return null;
  const sorted = [...snapshots].sort((a, b) => a.computed_at.localeCompare(b.computed_at));
  const to = sorted[sorted.length - 1];
  if (to.computed_at <= since) return null;
  const before = sorted.filter((s) => s.computed_at <= since);
  const from = before[before.length - 1];
  if (!from) return null;
  const installedFrom = Math.round(from.brand_first_pct * 100);
  const installedTo = Math.round(to.brand_first_pct * 100);
  const out: Changes = {
    since,
    runAt: to.computed_at,
    installedFrom,
    installedTo,
    installedDelta: installedTo - installedFrom,
    sessionsAdded: to.n_sessions - from.n_sessions,
    sitesAdded: to.n_sites_read - from.n_sites_read,
  };
  if (out.installedDelta === 0 && out.sessionsAdded === 0 && out.sitesAdded === 0) return null;
  return out;
}

/** "+3 points", "-2 points", "no change". */
export function describeDelta(points: number): string {
  if (points === 0) return "no change";
  const n = Math.abs(points);
  return `${points > 0 ? "+" : "-"}${n} point${n === 1 ? "" : "s"}`;
}
