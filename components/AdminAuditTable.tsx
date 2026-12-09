"use client";

import { useEffect, useState } from "react";
import { THead, TBody, TR, TH, TD } from "./Table";
import { SkeletonLines } from "./Skeleton";
import { timeAgo } from "@/lib/format";
import { ACTION_GROUPS, ADMIN_ACTIONS, describeChange, type AdminAuditEvent } from "@/lib/adminAudit";

const selectClass = "rounded-md border border-border bg-surface px-2 py-1 text-xs text-ink outline-none focus:border-accent";

/** Admin Monitoring -> Audit tab (ADM-12): every admin change across clients,
 *  newest first, with who, when and what changed. Filters by admin, client
 *  and type. Entries can't be edited or deleted. */
export default function AdminAuditTable() {
  const [events, setEvents] = useState<AdminAuditEvent[] | null>(null);
  const [actors, setActors] = useState<string[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [actor, setActor] = useState("");
  const [category, setCategory] = useState("");
  const [type, setType] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/admin/clients")
      .then((r) => r.json())
      .then((j) => setCategories((j?.clients ?? []).map((c: { category: string }) => c.category)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const params = new URLSearchParams();
    if (actor) params.set("actor", actor);
    if (category) params.set("category", category);
    if (type) params.set("type", type);
    fetch(`/api/admin/monitoring/audit?${params}`)
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok || json?.ok === false) {
          setError(json?.error || "Failed to load the audit log.");
          return;
        }
        setError(null);
        setEvents(json.events);
        setActors(json.actors ?? []);
      })
      .catch(() => setError("Failed to load the audit log."));
  }, [actor, category, type]);

  if (error) return <p className="text-sm text-warning">{error}</p>;
  if (!events) return <SkeletonLines count={5} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <select value={actor} onChange={(e) => setActor(e.target.value)} className={selectClass} aria-label="Admin">
          <option value="">Every admin</option>
          {actors.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        <select value={category} onChange={(e) => setCategory(e.target.value)} className={selectClass} aria-label="Client">
          <option value="">Every client</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select value={type} onChange={(e) => setType(e.target.value)} className={selectClass} aria-label="Type">
          <option value="">Every type</option>
          {ACTION_GROUPS.map((g) => (
            <optgroup key={g.id} label={g.label}>
              <option value={g.id}>All {g.label.toLowerCase()}</option>
              {Object.entries(ADMIN_ACTIONS)
                .filter(([id]) => id.startsWith(`${g.id}.`))
                .map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
        <span className="text-xs text-muted">Every admin change, newest first. Entries can't be edited or deleted; passwords are never recorded.</span>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
        <table className="w-full border-collapse text-sm">
          <THead>
            <TR>
              <TH className="!px-3">When</TH>
              <TH className="!px-3">Admin</TH>
              <TH className="!px-3">What</TH>
              <TH className="!px-3">Client</TH>
              <TH className="!px-3">Who or what it changed</TH>
              <TH className="!px-3">Before → after</TH>
            </TR>
          </THead>
          <TBody>
            {events.length === 0 ? (
              <TR>
                <TD className="!px-3 py-8 text-center text-muted" colSpan={6}>
                  No admin changes recorded{actor || category || type ? " for these filters" : " yet"}.
                </TD>
              </TR>
            ) : (
              events.map((e) => {
                const changes = describeChange(e.before, e.after);
                return (
                  <TR key={e.id}>
                    <TD className="!px-3 whitespace-nowrap text-xs text-muted" title={new Date(e.occurred_at).toLocaleString()}>
                      {timeAgo(e.occurred_at)}
                    </TD>
                    <TD className="!px-3 text-xs text-ink">{e.actor_email ?? "System"}</TD>
                    <TD className="!px-3 text-xs font-medium text-ink">{ADMIN_ACTIONS[e.action as keyof typeof ADMIN_ACTIONS] ?? e.action}</TD>
                    <TD className="!px-3 text-xs text-muted">{e.category ?? "—"}</TD>
                    <TD className="!px-3 max-w-[200px] break-words text-xs text-muted">{e.target}</TD>
                    <TD className="!px-3 max-w-[380px] text-xs text-muted">
                      {changes.length > 0 ? changes.map((c) => <div key={c}>{c}</div>) : "—"}
                      {e.note && <div className="text-caption">Note: {e.note}</div>}
                    </TD>
                  </TR>
                );
              })
            )}
          </TBody>
        </table>
      </div>
    </div>
  );
}
