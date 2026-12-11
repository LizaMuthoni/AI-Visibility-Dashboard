"use client";

import { useEffect, useState } from "react";
import { changesSince, describeDelta, visitWindow, type Changes, type Snapshot, type VisitTimes } from "@/lib/sinceLastVisit";

/** T-40: a short card on the Overview, "Since you were last here". The last-visit
 *  times are kept in this browser, per client, so nothing about people is stored. */
export default function SinceLastVisit({ category }: { category: string }) {
  const [changes, setChanges] = useState<Changes | null>(null);

  useEffect(() => {
    let cancelled = false;
    const key = `agentsq_visit_${category}`;
    let stored: VisitTimes = { previous: null, lastSeen: null };
    try {
      const raw = window.localStorage.getItem(key);
      if (raw) stored = JSON.parse(raw) as VisitTimes;
    } catch {
      // Unreadable value: treat as a first visit.
    }
    const next = visitWindow(stored, new Date());
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Storage blocked: the card just never shows.
    }
    if (!next.previous) return;
    fetch(`/api/metrics-history?category=${encodeURIComponent(category)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { ok?: boolean; snapshots?: Snapshot[] } | null) => {
        if (cancelled || !j?.ok || !j.snapshots) return;
        setChanges(changesSince(j.snapshots, next.previous));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [category]);

  if (!changes) return null;
  const when = new Date(changes.since).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  return (
    <section className="mt-4 rounded-lg border border-border bg-surface px-4 py-3" aria-label="What changed since your last visit">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">Since you were last here ({when})</div>
      <ul className="mt-1.5 flex flex-wrap gap-x-6 gap-y-1 text-sm text-ink">
        <li>
          Installed first: <span className="font-semibold tabular-nums">{changes.installedFrom}% to {changes.installedTo}%</span>{" "}
          <span className="text-muted">({describeDelta(changes.installedDelta)})</span>
        </li>
        {changes.sessionsAdded !== 0 && (
          <li>
            <span className="font-semibold tabular-nums">{changes.sessionsAdded > 0 ? "+" : ""}{changes.sessionsAdded}</span> sessions
          </li>
        )}
        {changes.sitesAdded !== 0 && (
          <li>
            <span className="font-semibold tabular-nums">{changes.sitesAdded > 0 ? "+" : ""}{changes.sitesAdded}</span> sites read
          </li>
        )}
      </ul>
    </section>
  );
}
