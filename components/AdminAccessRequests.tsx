"use client";

import { useEffect, useState } from "react";
import { Copy, Check, Mail } from "lucide-react";
import { THead, TBody, TR, TH, TD } from "./Table";
import { SkeletonLines } from "./Skeleton";
import { allowedActions, type AccessRequestRow, type AccessRequestStatus } from "@/lib/accessRequests";

const STATUS_STYLES: Record<AccessRequestStatus, string> = {
  new: "bg-info-soft text-info-ink",
  approved: "bg-info-soft text-info-ink",
  invited: "bg-positive-soft text-positive-ink",
  declined: "bg-neutral-soft text-muted",
};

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

/** Access requests from the website (J-05) and the invite flow (J-07): pick
 *  a category with no login yet and the requester gets an email to set
 *  their password. Lives on the Clients page above the logins table. */
export default function AdminAccessRequests({ onAccountCreated }: { onAccountCreated?: () => void }) {
  const [requests, setRequests] = useState<AccessRequestRow[] | null>(null);
  const [invitable, setInvitable] = useState<Invitable[]>([]);
  const [chosen, setChosen] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [links, setLinks] = useState<Record<number, string>>({});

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
  }

  useEffect(() => {
    load();
  }, []);

  async function act(request: AccessRequestRow, action: "invite" | "resend" | "decline") {
    if (action === "decline" && !window.confirm(`Decline the request from ${request.full_name} (${request.company})?`)) return;
    setBusyId(request.id);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/access-requests/${request.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, category: chosen[request.id] }),
      });
      const json = await res.json().catch(() => ({}));
      if (!json?.ok) {
        setMessage(json?.error || "Something went wrong.");
        return;
      }
      if (action === "decline") setMessage(`Declined ${request.full_name}'s request.`);
      else if (json.emailed) setMessage(`Sent ${request.email} a link to set their password.`);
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

  const waiting = requests.filter((r) => r.status === "new" || r.status === "approved").length;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-ink">Access requests</h2>
          <p className="text-xs text-muted">
            From the website&apos;s Request access form. Inviting creates the category&apos;s login and emails a link to set the
            password. New logins start with no agents: grant them in the table below.
          </p>
        </div>
        <span className="text-xs text-muted">{waiting} waiting</span>
      </div>
      {message && <p className="text-xs text-muted">{message}</p>}

      {requests.length === 0 ? (
        <p className="rounded-xl border border-border bg-surface px-4 py-6 text-center text-xs text-muted">No access requests yet.</p>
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
              {requests.map((r) => {
                const actions = allowedActions(r.status);
                return (
                  <TR key={r.id} className="align-top transition-colors hover:bg-bg/60">
                    <TD className="!px-3">
                      <div className="font-medium text-ink">
                        {r.full_name} <span className="font-normal text-muted">· {r.company}</span>
                      </div>
                      <div className="text-[11px] text-muted">
                        <a href={`mailto:${r.email}`} className="hover:text-ink hover:underline">
                          {r.email}
                        </a>
                        {r.website && <> · {r.website}</>}
                      </div>
                    </TD>
                    <TD className="!px-3 max-w-[260px] whitespace-pre-wrap text-xs text-muted">{r.note || "—"}</TD>
                    <TD className="!px-3 whitespace-nowrap text-xs text-muted">{new Date(r.created_at).toLocaleDateString()}</TD>
                    <TD className="!px-3">
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLES[r.status]}`}>{r.status}</span>
                      {r.category && <div className="mt-1 text-[11px] text-muted">Login: {r.category}</div>}
                    </TD>
                    <TD className="!px-3 text-right">
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {actions.includes("invite") && (
                          <>
                            <select
                              value={chosen[r.id] ?? ""}
                              onChange={(e) => setChosen((prev) => ({ ...prev, [r.id]: e.target.value }))}
                              aria-label={`Category for ${r.full_name}`}
                              className="rounded border border-border bg-bg px-2 py-1 text-xs text-ink outline-none focus:border-accent"
                            >
                              <option value="">{invitable.length ? "Choose category…" : "No category without a login"}</option>
                              {invitable.map((c) => (
                                <option key={c.category} value={c.category}>
                                  {c.brand} ({c.category})
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={busyId === r.id || !chosen[r.id]}
                              onClick={() => act(r, "invite")}
                              className="flex items-center gap-1 rounded bg-accent px-2 py-1 text-xs font-medium text-accent-ink transition hover:bg-accent/90 disabled:opacity-50"
                            >
                              <Mail className="h-3.5 w-3.5" />
                              Invite
                            </button>
                          </>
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
