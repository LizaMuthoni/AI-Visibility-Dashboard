"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

type Ticket = {
  id: number;
  category: string;
  brand: string;
  fix_title: string;
  fix_id?: string | null;
  requester_email: string | null;
  urgency: "low" | "medium" | "high";
  message: string | null;
  status: "open" | "in_progress" | "resolved";
  owner_id: string | null;
  deliverable_note: string | null;
  evidence: string | null;
  prior_attempts: string | null;
  blockers: string | null;
  next_step: string | null;
  completion_evidence: string | null;
  created_at: string;
  resolved_at: string | null;
};
type Owner = { id: string; name: string };

const STATUS_LABEL: Record<Ticket["status"], string> = { open: "Open", in_progress: "In progress", resolved: "Resolved" };
const URGENCY_STYLE: Record<Ticket["urgency"], string> = {
  low: "text-muted",
  medium: "text-ink",
  high: "font-semibold text-warning",
};

function TicketCard({ ticket, owners, onSaved }: { ticket: Ticket; owners: Owner[]; onSaved: (t: Ticket) => void }) {
  const [status, setStatus] = useState(ticket.status);
  const [ownerId, setOwnerId] = useState(ticket.owner_id ?? "");
  const [blockers, setBlockers] = useState(ticket.blockers ?? "");
  const [nextStep, setNextStep] = useState(ticket.next_step ?? "");
  const [deliverable, setDeliverable] = useState(ticket.deliverable_note ?? "");
  const [proof, setProof] = useState(ticket.completion_evidence ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function save() {
    if (saving) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const res = await fetch(`/api/fixes/activation/${ticket.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status,
          ownerId: ownerId || null,
          blockers,
          nextStep,
          deliverableNote: deliverable,
          completionEvidence: proof,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setError(json?.error || "Failed to save");
        return;
      }
      setSaved(true);
      if (json.request) onSaved({ ...ticket, ...json.request });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const input = "w-full rounded-md border border-border bg-bg px-2 py-1.5 text-xs text-ink placeholder-muted outline-none focus:border-accent";

  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-label">{ticket.fix_title}</p>
          {ticket.fix_id && <p className="font-mono text-[10px] text-caption">Fix ID: {ticket.fix_id}</p>}
          <p className="text-xs text-muted">
            {ticket.brand} · {ticket.requester_email ?? "unknown requester"} · {new Date(ticket.created_at).toLocaleDateString()} ·{" "}
            <span className={URGENCY_STYLE[ticket.urgency]}>{ticket.urgency} urgency</span>
          </p>
        </div>
        <a
          href={`/fixes?category=${encodeURIComponent(ticket.category)}&fix=${encodeURIComponent(ticket.fix_id ?? ticket.fix_title)}&tab=track`}
          className="text-[11px] text-accent hover:underline"
        >
          Open the fix
        </a>
      </div>

      {ticket.message && <p className="mt-2 whitespace-pre-wrap text-xs text-ink">{ticket.message}</p>}

      {(ticket.evidence || ticket.prior_attempts) && (
        <details className="mt-2 text-xs">
          <summary className="cursor-pointer text-muted hover:text-ink">Evidence and what was already tried</summary>
          {ticket.evidence && (
            <div className="mt-1.5">
              <p className="font-medium text-ink">Observed evidence</p>
              <p className="whitespace-pre-wrap text-muted">{ticket.evidence}</p>
            </div>
          )}
          {ticket.prior_attempts && (
            <div className="mt-1.5">
              <p className="font-medium text-ink">Already tried</p>
              <p className="whitespace-pre-wrap text-muted">{ticket.prior_attempts}</p>
            </div>
          )}
        </details>
      )}

      <div className="mt-3 grid gap-2 md:grid-cols-2">
        <label className="space-y-1 text-[11px] text-muted">
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value as Ticket["status"])} className={input}>
            {(Object.keys(STATUS_LABEL) as Ticket["status"][]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-[11px] text-muted">
          Owner
          <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)} className={input}>
            <option value="">Unassigned</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-[11px] text-muted">
          Blockers
          <input value={blockers} onChange={(e) => setBlockers(e.target.value)} placeholder="What is in the way?" maxLength={1000} className={input} />
        </label>
        <label className="space-y-1 text-[11px] text-muted">
          Next step
          <input value={nextStep} onChange={(e) => setNextStep(e.target.value)} placeholder="What happens next, and who does it?" maxLength={1000} className={input} />
        </label>
        <label className="space-y-1 text-[11px] text-muted md:col-span-2">
          Deliverable
          <textarea value={deliverable} onChange={(e) => setDeliverable(e.target.value)} rows={2} placeholder="What the team delivered" maxLength={2000} className={`${input} resize-none`} />
        </label>
        <label className="space-y-1 text-[11px] text-muted md:col-span-2">
          Completion evidence (required to resolve)
          <input value={proof} onChange={(e) => setProof(e.target.value)} placeholder="A page URL, PR or commit showing it is live" maxLength={1000} className={input} />
        </label>
      </div>

      <div className="mt-3 flex items-center justify-end gap-2">
        {error && <span className="mr-auto text-[11px] text-warning">{error}</span>}
        {saved && !error && <span className="mr-auto text-[11px] text-positive-ink">Saved</span>}
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="flex items-center gap-1 rounded-full bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink hover:bg-accent/90 disabled:opacity-50"
        >
          {saving && <Loader2 className="h-3 w-3 animate-spin" />}
          Save ticket
        </button>
      </div>
    </div>
  );
}

export default function ActivationQueue() {
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [owners, setOwners] = useState<Owner[]>([]);
  const [filter, setFilter] = useState<"active" | "all">("active");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch("/api/activation/queue")
      .then((res) => res.json())
      .then((json) => {
        if (!json?.ok) setError(json?.error || "Failed to load the queue");
        else setTickets(json.requests);
      })
      .catch(() => setError("Failed to load the queue"));
    fetch("/api/fixes/owners")
      .then((res) => res.json())
      .then((json) => setOwners(json?.owners ?? []))
      .catch(() => setOwners([]));
  }, []);

  useEffect(load, [load]);

  if (error) return <p className="text-sm text-warning">{error}</p>;
  if (!tickets) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading…
      </p>
    );
  }

  const shown = filter === "active" ? tickets.filter((t) => t.status !== "resolved") : tickets;
  return (
    <div className="space-y-4">
      <div className="flex gap-1.5 text-xs">
        {(["active", "all"] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`rounded-full border px-3 py-1 ${filter === f ? "border-accent text-accent" : "border-border text-muted hover:text-ink"}`}
          >
            {f === "active" ? `Open and in progress (${tickets.filter((t) => t.status !== "resolved").length})` : `All (${tickets.length})`}
          </button>
        ))}
      </div>
      {shown.length === 0 && <p className="text-sm text-muted">No tickets here.</p>}
      {shown.map((t) => (
        <TicketCard key={t.id} ticket={t} owners={owners} onSaved={(next) => setTickets((prev) => prev?.map((p) => (p.id === next.id ? { ...p, ...next } : p)) ?? prev)} />
      ))}
    </div>
  );
}
