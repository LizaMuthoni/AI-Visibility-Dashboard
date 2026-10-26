"use client";

import { useEffect, useState } from "react";
import { KeyRound, Trash2, UserPlus, Bot } from "lucide-react";
import { THead, TBody, TR, TH, TD } from "./Table";
import { SkeletonLines } from "./Skeleton";
import { AGENT_REGISTRY } from "@/lib/agents";

interface ClientRow {
  category: string;
  brand: string;
  provisioned: boolean;
  clientId: string | null;
  allowedAgents: string[];
  createdAt: string | null;
}

/** Inline password entry used for both "create" and "reset password" - kept
 *  as one small component since the two actions only differ in the submit
 *  handler the parent passes in. */
function PasswordForm({
  busy,
  confirmLabel,
  onCancel,
  onSubmit,
}: {
  busy: boolean;
  confirmLabel: string;
  onCancel: () => void;
  onSubmit: (password: string) => void;
}) {
  const [password, setPassword] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(password);
      }}
      className="flex items-center gap-1.5"
    >
      <input
        autoFocus
        type="text"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="New password (min 8 chars)"
        className="w-48 rounded border border-border bg-bg px-2 py-1 text-xs text-ink placeholder-muted outline-none focus:border-accent"
      />
      <button
        type="submit"
        disabled={busy || password.length < 8}
        className="rounded bg-accent px-2 py-1 text-xs font-medium text-accent-ink transition hover:bg-accent/90 disabled:opacity-50"
      >
        {confirmLabel}
      </button>
      <button type="button" onClick={onCancel} className="text-xs text-muted hover:text-ink">
        Cancel
      </button>
    </form>
  );
}

/** Checkbox picker for which of the 8 tracked agents a client can access -
 *  starts pre-checked with whatever's already granted. */
function AgentsForm({
  initial,
  busy,
  onCancel,
  onSubmit,
}: {
  initial: string[];
  busy: boolean;
  onCancel: () => void;
  onSubmit: (allowedAgents: string[]) => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set(initial));

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="w-56 rounded-md border border-border bg-bg p-2">
      <div className="space-y-1">
        {AGENT_REGISTRY.map((a) => (
          <label key={a.id} className="flex items-center gap-2 text-xs text-ink">
            <input type="checkbox" checked={selected.has(a.id)} onChange={() => toggle(a.id)} />
            {a.label}
          </label>
        ))}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => onSubmit(Array.from(selected))}
          className="rounded bg-accent px-2 py-1 text-xs font-medium text-accent-ink transition hover:bg-accent/90 disabled:opacity-50"
        >
          Save
        </button>
        <button type="button" onClick={onCancel} className="text-xs text-muted hover:text-ink">
          Cancel
        </button>
      </div>
    </div>
  );
}

export default function AdminClientsTable() {
  const [clients, setClients] = useState<ClientRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formOpenFor, setFormOpenFor] = useState<string | null>(null);
  const [agentsFormOpenFor, setAgentsFormOpenFor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function load() {
    const res = await fetch("/api/admin/clients");
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.ok === false) {
      setError(json?.error || "Failed to load clients.");
      return;
    }
    setClients(json.clients);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(category: string, password: string) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/clients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, password }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) throw new Error(json?.error || "Failed to create the account.");
      setMessage(`Created a login for "${category}".`);
      setFormOpenFor(null);
      await load();
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleReset(category: string, password: string) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/clients/${encodeURIComponent(category)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) throw new Error(json?.error || "Failed to reset the password.");
      setMessage(`Password reset for "${category}".`);
      setFormOpenFor(null);
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove(category: string) {
    if (!confirm(`Remove the login for "${category}"? They won't be able to sign in until recreated.`)) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/clients/${encodeURIComponent(category)}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) throw new Error(json?.error || "Failed to remove the account.");
      setMessage(`Removed the login for "${category}".`);
      await load();
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateAgents(category: string, allowedAgents: string[]) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/clients/${encodeURIComponent(category)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allowedAgents }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) throw new Error(json?.error || "Failed to update agent access.");
      setMessage(`Updated agent access for "${category}".`);
      setAgentsFormOpenFor(null);
      await load();
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (error) {
    return <p className="text-sm text-warning">{error}</p>;
  }

  if (!clients) {
    return <SkeletonLines count={5} />;
  }

  return (
    <div className="space-y-3">
      {message && <p className="text-xs text-muted">{message}</p>}
      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        <table className="w-full border-collapse text-sm">
          <THead>
            <TR>
              <TH className="!px-2">Category</TH>
              <TH className="!px-2">Client ID</TH>
              <TH className="!px-2">Status</TH>
              <TH className="!px-2">Agents</TH>
              <TH className="!px-2">Created</TH>
              <TH className="!px-2 text-right">Actions</TH>
            </TR>
          </THead>
          <TBody>
            {clients.map((c) => (
              <TR key={c.category}>
                <TD className="!px-2 font-medium">{c.brand}</TD>
                <TD className="!px-2 max-w-[110px] truncate text-muted" title={c.clientId ?? undefined}>
                  {c.clientId ?? "—"}
                </TD>
                <TD className="!px-2">
                  {c.provisioned ? (
                    <span className="rounded-full bg-positive-soft px-2 py-0.5 text-xs font-medium text-positive-ink">
                      Provisioned
                    </span>
                  ) : (
                    <span className="rounded-full bg-neutral-soft px-2 py-0.5 text-xs font-medium text-muted">
                      Not set up
                    </span>
                  )}
                </TD>
                <TD className="!px-2">
                  {!c.provisioned ? (
                    <span className="text-muted">—</span>
                  ) : agentsFormOpenFor === c.category ? (
                    <AgentsForm
                      initial={c.allowedAgents}
                      busy={busy}
                      onCancel={() => setAgentsFormOpenFor(null)}
                      onSubmit={(allowedAgents) => handleUpdateAgents(c.category, allowedAgents)}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setAgentsFormOpenFor(c.category)}
                      className="flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                    >
                      <Bot className="h-3.5 w-3.5" />
                      {c.allowedAgents.length === 0 ? "No agents granted" : `${c.allowedAgents.length} agent${c.allowedAgents.length === 1 ? "" : "s"}`}
                    </button>
                  )}
                </TD>
                <TD className="!px-2 text-muted">{c.createdAt ? new Date(c.createdAt).toLocaleDateString() : "—"}</TD>
                <TD className="!px-2">
                  <div className="flex items-center justify-end gap-2">
                    {formOpenFor === c.category ? (
                      <PasswordForm
                        busy={busy}
                        confirmLabel={c.provisioned ? "Save" : "Create"}
                        onCancel={() => setFormOpenFor(null)}
                        onSubmit={(password) =>
                          c.provisioned ? handleReset(c.category, password) : handleCreate(c.category, password)
                        }
                      />
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => setFormOpenFor(c.category)}
                          className="flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                        >
                          {c.provisioned ? <KeyRound className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
                          {c.provisioned ? "Reset password" : "Create login"}
                        </button>
                        {c.provisioned && (
                          <button
                            type="button"
                            onClick={() => handleRemove(c.category)}
                            className="flex items-center gap-1 text-xs text-muted transition hover:text-warning"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Remove
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </TD>
              </TR>
            ))}
          </TBody>
        </table>
      </div>
    </div>
  );
}
