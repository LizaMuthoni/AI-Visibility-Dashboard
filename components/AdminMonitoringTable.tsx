"use client";

import { useEffect, useMemo, useState } from "react";
import { LogIn, LogOut, Search, Activity } from "lucide-react";
import { THead, TBody, TR, TH, TD } from "./Table";
import { SkeletonLines } from "./Skeleton";
import StatTile from "./StatTile";
import RoleBadge from "./RoleBadge";

interface AuthEvent {
  id: number;
  userId: string | null;
  email: string;
  role: string;
  category: string | null;
  eventType: "login" | "logout";
  occurredAt: string;
  ip: string | null;
}

export default function AdminMonitoringTable() {
  const [events, setEvents] = useState<AuthEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    (async () => {
      const res = await fetch("/api/admin/monitoring");
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) {
        setError(json?.error || "Failed to load monitoring data.");
        return;
      }
      setEvents(json.events);
    })();
  }, []);

  const stats = useMemo(() => {
    if (!events) return null;
    const latestByEmail = new Map<string, AuthEvent>();
    for (const e of events) {
      // events are ordered newest-first, so the first one seen per email is the latest.
      if (!latestByEmail.has(e.email)) latestByEmail.set(e.email, e);
    }
    const signedIn = Array.from(latestByEmail.values()).filter((e) => e.eventType === "login").length;
    const today = new Date().toDateString();
    const loginsToday = events.filter((e) => e.eventType === "login" && new Date(e.occurredAt).toDateString() === today).length;
    return { signedIn, loginsToday, total: events.length };
  }, [events]);

  const filtered = useMemo(() => {
    if (!events) return null;
    const q = query.trim().toLowerCase();
    if (!q) return events;
    return events.filter((e) => e.email.toLowerCase().includes(q) || (e.category ?? "").toLowerCase().includes(q));
  }, [events, query]);

  if (error) return <p className="text-sm text-warning">{error}</p>;
  if (!events || !filtered || !stats) return <SkeletonLines count={5} />;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <StatTile label="Currently signed in" value={String(stats.signedIn)} accent />
        <StatTile label="Logins today" value={String(stats.loginsToday)} />
        <StatTile label="Total events" value={String(stats.total)} />
      </div>

      <div className="relative w-64">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search email or category…"
          className="w-full rounded-md border border-border bg-surface py-1.5 pl-8 pr-3 text-xs text-ink placeholder-muted outline-none focus:border-accent"
        />
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
        <table className="w-full border-collapse text-sm">
          <THead>
            <TR>
              <TH className="!px-3">Event</TH>
              <TH className="!px-3">User</TH>
              <TH className="!px-3">Tag</TH>
              <TH className="!px-3">Category</TH>
              <TH className="!px-3">Time</TH>
              <TH className="!px-3">IP</TH>
            </TR>
          </THead>
          <TBody>
            {filtered.map((e) => (
              <TR key={e.id} className="transition-colors hover:bg-bg/60">
                <TD className="!px-3">
                  {e.eventType === "login" ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-positive-soft px-2 py-0.5 text-xs font-medium text-positive-ink">
                      <LogIn className="h-3 w-3" />
                      Login
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-neutral-soft px-2 py-0.5 text-xs font-medium text-muted">
                      <LogOut className="h-3 w-3" />
                      Logout
                    </span>
                  )}
                </TD>
                <TD className="!px-3 font-medium text-ink">{e.email}</TD>
                <TD className="!px-3">
                  <RoleBadge role={e.role} />
                </TD>
                <TD className="!px-3 text-muted">{e.category ?? "—"}</TD>
                <TD className="!px-3 text-muted">{new Date(e.occurredAt).toLocaleString()}</TD>
                <TD className="!px-3 text-muted">{e.ip ?? "—"}</TD>
              </TR>
            ))}
          </TBody>
        </table>
        {filtered.length === 0 && (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <Activity className="h-6 w-6 text-muted" />
            <p className="text-sm text-muted">{events.length === 0 ? "No sign-in activity yet." : `No matches for "${query}".`}</p>
          </div>
        )}
      </div>
    </div>
  );
}
