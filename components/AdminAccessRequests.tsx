"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Copy, Check, Mail, Pencil } from "lucide-react";
import { THead, TBody, TR, TH, TD } from "./Table";
import { SkeletonLines } from "./Skeleton";
import {
  allowedActions,
  daysWaiting,
  isAccepted,
  defaultFilter,
  filterCounts,
  isWaiting,
  matchesFilter,
  wantsSampleReport,
  MAX_TEAM_NOTE_LENGTH,
  REPLY_WITHIN_DAYS,
  REQUEST_FILTERS,
  type AccessRequestRow,
  type AccessRequestStatus,
  type RequestFilter,
} from "@/lib/accessRequests";

const STATUS_STYLES: Record<AccessRequestStatus, string> = {
  new: "bg-info-soft text-info-ink",
  approved: "bg-info-soft text-info-ink",
  invited: "bg-positive-soft text-positive-ink",
  declined: "bg-neutral-soft text-muted",
};

/** The dropdown's first choice: a brand-new client, who has no category yet. */
const NEW_CLIENT = "__new";

interface Invitable {
  category: string;
  brand: string;
}

/** Shown when the invite email couldn't be sent: the admin passes the
 *  set-password link on another way. */
function LinkReveal({ link, onDismiss }: { link: string; onDismiss: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-1.5 flex items-center gap-1.5">
      <code className="max-w-[220px] truncate rounded border border-warning/40 bg-warning-soft px-2 py-1 text-[11px] text-warning-ink" title={link}>
        {link}
      </code>
      <button
        type="button"
        onClick={async () => {
          await navigator.clipboard.writeText(link);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
        title="Copy link"
        className="rounded border border-border p-1 text-muted transition hover:border-accent hover:text-accent"
      >
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
      <button type="button" onClick={onDismiss} className="text-xs text-muted hover:text-ink">
        Done
      </button>
    </div>
  );
}

/** The team's note on a request: shown under the requester, edited in place. */
function TeamNote({ request, onSave }: { request: AccessRequestRow; onSave: (note: string) => Promise<boolean> }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const note = request.team_note ?? "";

  if (draft === null) {
    return (
      <div className="mt-1.5 flex items-start gap-1.5 text-[11px]">
        {note && <span className="whitespace-pre-wrap text-ink">{note}</span>}
        <button type="button" onClick={() => setDraft(note)} className="flex shrink-0 items-center gap-1 text-muted hover:text-ink">
          <Pencil className="h-3 w-3" />
          {note ? "Edit" : "Add team note"}
        </button>
      </div>
    );
  }
  return (
    <div className="mt-1.5 space-y-1">
      <textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        maxLength={MAX_TEAM_NOTE_LENGTH}
        rows={2}
        placeholder="Who is replying, what was agreed, why it was declined…"
        aria-label={`Team note for ${request.full_name}`}
        className="w-full rounded border border-border bg-bg px-2 py-1 text-xs text-ink outline-none focus:border-accent"
      />
      <div className="flex gap-2 text-xs">
        <button
          type="button"
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            const ok = await onSave(draft);
            setSaving(false);
            if (ok) setDraft(null);
          }}
          className="font-medium text-accent hover:underline disabled:opacity-50"
        >
          Save
        </button>
        <button type="button" onClick={() => setDraft(null)} className="text-muted hover:text-ink">
          Cancel
        </button>
      </div>
    </div>
  );
}

/** Access requests from the website (J-05) and the invite flow (J-07): pick
 *  a category with no login yet and the requester gets an email to set
 *  their password. Lives on the Clients page above the logins table, opens
 *  on the requests still waiting, and keeps a team note per request (ADM-04). */
export default function AdminAccessRequests({ onAccountCreated }: { onAccountCreated?: () => void }) {
  const [requests, setRequests] = useState<AccessRequestRow[] | null>(null);
  const [invitable, setInvitable] = useState<Invitable[]>([]);
  const [chosen, setChosen] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [links, setLinks] = useState<Record<number, string>>({});
  const [filter, setFilter] = useState<RequestFilter | null>(null);

  async function load() {
    const res = await fetch("/api/admin/access-requests");
    const json = await res.json().catch(() => ({}));
    if (!json?.ok) {
      setMessage(json?.error || "Couldn't load access requests.");
      setRequests([]);
      return;
    }
    setRequests(json.requests);
    setInvitable(json.invitable);
    setFilter((current) => current ?? defaultFilter(json.requests));
  }

  async function saveNote(request: AccessRequestRow, note: string): Promise<boolean> {
    setMessage(null);
    const res = await fetch(`/api/admin/access-requests/${request.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "note", note }),
    });
    const json = await res.json().catch(() => ({}));
    if (!json?.ok) {
      setMessage(json?.error || "Couldn't save the note.");
      return false;
    }
    setRequests((prev) => prev?.map((r) => (r.id === request.id ? { ...r, team_note: json.team_note } : r)) ?? prev);
    return true;
  }

  useEffect(() => {
    load();
  }, []);

  async function act(request: AccessRequestRow, action: "accept" | "invite" | "resend" | "decline") {
    if (action === "decline" && !window.confirm(`Decline the request from ${request.full_name} (${request.company})?`)) return;
    setBusyId(request.id);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/access-requests/${request.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          action === "accept" && (chosen[request.id] ?? NEW_CLIENT) === NEW_CLIENT
            ? { action, newClient: true }
            : { action, category: chosen[request.id] }
        ),
      });
      const json = await res.json().catch(() => ({}));
      if (!json?.ok) {
        setMessage(json?.error || "Something went wrong.");
        return;
      }
      if (action === "decline") setMessage(`Declined ${request.full_name}'s request.`);
      else if (action === "accept") {
        setMessage(
          json.emailed
            ? `Accepted. Told ${request.email} we're working on it. Send access when their report is ready.`
            : `Accepted, but the "we're working on it" email failed (${json.error}). Let them know another way.`
        );
      } else if (json.emailed) setMessage(`Sent ${request.email} a link to set their password.`);
      else {
        setMessage(`The login is ready, but the email failed (${json.error}). Send them the link below.`);
        if (json.link) setLinks((prev) => ({ ...prev, [request.id]: json.link }));
      }
      if (action === "invite") onAccountCreated?.();
      await load();
    } finally {
      setBusyId(null);
    }
  }

  if (!requests) return <SkeletonLines count={3} />;

  const counts = filterCounts(requests);
  const active = filter ?? "all";
  const shown = requests.filter((r) => matchesFilter(r.status, active));

  return (
    <section id="access-requests" className="scroll-mt-6 space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-ink">Access requests</h2>
          <p className="text-xs text-muted">
            From the website&apos;s Request access form. Accepting a new client creates their category and emails them that we&apos;re
            working on it; no login yet. When their report is ready, Send access creates the login and emails the link to set a
            password. New logins start with no agents: grant them in the table below.
          </p>
        </div>
        <span className="text-xs text-muted">{counts.new} waiting</span>
      </div>
      {message && <p className="text-xs text-muted">{message}</p>}

      {requests.length > 0 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show requests">
          {REQUEST_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={active === f.id}
              onClick={() => setFilter(f.id)}
              className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                active === f.id ? "border-accent bg-accent/10 font-medium text-accent" : "border-border text-muted hover:text-ink"
              }`}
            >
              {f.label} <span className="tabular-nums">{counts[f.id]}</span>
            </button>
          ))}
        </div>
      )}

      {requests.length === 0 ? (
        <p className="rounded-xl border border-border bg-surface px-4 py-6 text-center text-xs text-muted">No access requests yet.</p>
      ) : shown.length === 0 ? (
        <p className="rounded-xl border border-border bg-surface px-4 py-6 text-center text-xs text-muted">
          Nothing here. {active === "new" ? "Every request has been handled." : ""}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
          <table className="w-full border-collapse text-sm">
            <THead>
              <TR>
                <TH className="!px-3">Requester</TH>
                <TH className="!px-3">Note</TH>
                <TH className="!px-3">Received</TH>
                <TH className="!px-3">Status</TH>
                <TH className="!px-3 text-right">Actions</TH>
              </TR>
            </THead>
            <TBody>
              {shown.map((r) => {
                const actions = allowedActions(r.status, r.category);
                const accepted = isAccepted(r);
                const waiting = isWaiting(r.status);
                const days = daysWaiting(r.created_at);
                return (
                  <TR key={r.id} className="align-top transition-colors hover:bg-bg/60">
                    <TD className="!px-3">
                      <div className="font-medium text-ink">
                        {r.full_name} <span className="font-normal text-muted">· {r.company}</span>
                        {wantsSampleReport(r.note) && (
                          <span className="ml-1.5 rounded-full bg-accent/10 px-2 py-0.5 text-[10px] font-medium text-accent">Sample report</span>
                        )}
                      </div>
                      <div className="text-[11px] text-muted">
                        <a href={`mailto:${r.email}`} className="hover:text-ink hover:underline">
                          {r.email}
                        </a>
                        {r.website && <> · {r.website}</>}
                      </div>
                      <TeamNote request={r} onSave={(note) => saveNote(r, note)} />
                    </TD>
                    <TD className="!px-3 max-w-[260px] whitespace-pre-wrap text-xs text-muted">{r.note || "—"}</TD>
                    <TD className="!px-3 whitespace-nowrap text-xs text-muted">
                      {new Date(r.created_at).toLocaleDateString()}
                      {waiting && (
                        <div className={days >= REPLY_WITHIN_DAYS ? "font-medium text-warning-ink" : ""}>
                          waiting {days === 0 ? "since today" : `${days} day${days === 1 ? "" : "s"}`}
                        </div>
                      )}
                      {waiting && !r.emailed_at && <div className="text-warning-ink">Team email not sent</div>}
                    </TD>
                    <TD className="!px-3">
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLES[r.status]}`}>{accepted ? "working on it" : r.status}</span>
                      {r.category && (
                        <div className="mt-1 text-[11px] text-muted">
                          Login:{" "}
                          <a href={`#client-${r.category}`} className="text-ink hover:underline">
                            {r.category}
                          </a>{" "}
                          ·{" "}
                          <Link href={`/overview?category=${encodeURIComponent(r.category)}`} className="hover:text-ink hover:underline">
                            dashboard
                          </Link>
                        </div>
                      )}
                    </TD>
                    <TD className="!px-3 text-right">
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {actions.includes("accept") && (
                          <>
                            <select
                              value={chosen[r.id] ?? NEW_CLIENT}
                              onChange={(e) => setChosen((prev) => ({ ...prev, [r.id]: e.target.value }))}
                              aria-label={`Category for ${r.full_name}`}
                              className="rounded border border-border bg-bg px-2 py-1 text-xs text-ink outline-none focus:border-accent"
                            >
                              <option value={NEW_CLIENT}>New client: {r.company}</option>
                              {invitable.length > 0 && (
                                <optgroup label="Existing category">
                                  {invitable.map((c) => (
                                    <option key={c.category} value={c.category}>
                                      {c.brand} ({c.category})
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                            </select>
                            <button
                              type="button"
                              disabled={busyId === r.id}
                              onClick={() => act(r, "accept")}
                              className="flex items-center gap-1 rounded bg-accent px-2 py-1 text-xs font-medium text-accent-ink transition hover:bg-accent/90 disabled:opacity-50"
                            >
                              <Mail className="h-3.5 w-3.5" />
                              Accept
                            </button>
                          </>
                        )}
                        {actions.includes("invite") && (
                          <button
                            type="button"
                            disabled={busyId === r.id}
                            onClick={() => act(r, "invite")}
                            className="flex items-center gap-1 rounded bg-accent px-2 py-1 text-xs font-medium text-accent-ink transition hover:bg-accent/90 disabled:opacity-50"
                          >
                            <Mail className="h-3.5 w-3.5" />
                            Send access
                          </button>
                        )}
                        {actions.includes("resend") && (
                          <button
                            type="button"
                            disabled={busyId === r.id}
                            onClick={() => act(r, "resend")}
                            className="flex items-center gap-1 text-xs font-medium text-accent hover:underline disabled:opacity-50"
                          >
                            <Mail className="h-3.5 w-3.5" />
                            Resend link
                          </button>
                        )}
                        {actions.includes("decline") && (
                          <button
                            type="button"
                            disabled={busyId === r.id}
                            onClick={() => act(r, "decline")}
                            className="text-xs text-muted hover:text-ink disabled:opacity-50"
                          >
                            Decline
                          </button>
                        )}
                      </div>
                      {links[r.id] && (
                        <div className="flex justify-end">
                          <LinkReveal
                            link={links[r.id]}
                            onDismiss={() =>
                              setLinks((prev) => {
                                const next = { ...prev };
                                delete next[r.id];
                                return next;
                              })
                            }
                          />
                        </div>
                      )}
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </table>
        </div>
      )}
    </section>
  );
}
