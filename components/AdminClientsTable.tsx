"use client";

import { useEffect, useMemo, useState } from "react";
import { KeyRound, Trash2, UserPlus, Bot, Search, Copy, Check, Users, Clock3, Mail, Send, X } from "lucide-react";
import { THead, TBody, TR, TH, TD } from "./Table";
import { SkeletonLines } from "./Skeleton";
import StatTile from "./StatTile";
import RoleBadge from "./RoleBadge";
import { AGENT_REGISTRY, CODING_AGENT_REGISTRY, type AgentInfo } from "@/lib/agents";
import { LOGIN_STATE_LABELS, type LoginAction, type LoginState } from "@/lib/clientLogins";
import { FEATURES, type FeatureId, type FeatureSet } from "@/lib/clientFeatures";
import { AI_MODELS_VISIBLE } from "@/lib/agentGroup";

interface ClientRow {
  category: string;
  brand: string;
  provisioned: boolean;
  clientId: string | null;
  allowedAgents: string[];
  status: "active" | "suspended" | "canceled";
  createdAt: string | null;
  ownLlmConnected: boolean;
  isDemo: boolean;
  /** ADM-03: when the login was last used, the invite it came from, and what can be done with it. */
  lastSignInAt: string | null;
  invite: { requestId: number; email: string; fullName: string; invitedAt: string | null } | null;
  loginState: LoginState;
  loginActions: LoginAction[];
  /** ADM-05: which optional parts of the app this client sees. */
  features: FeatureSet;
}

function shortDate(value: string): string {
  return new Date(value).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}

/** One line under the status: where the login stands. */
function loginStateLine(c: ClientRow): string | null {
  switch (c.loginState) {
    case "invited":
      return c.invite?.invitedAt ? `${LOGIN_STATE_LABELS.invited} since ${shortDate(c.invite.invitedAt)}` : LOGIN_STATE_LABELS.invited;
    case "active":
      return c.lastSignInAt ? `Last signed in ${shortDate(c.lastSignInAt)}` : null;
    case "never_used":
      return LOGIN_STATE_LABELS.never_used;
    default:
      return null;
  }
}

/** A set-password link the server couldn't email, to pass on another way. */
function LinkReveal({ link, note, onDismiss }: { link: string; note: string; onDismiss: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-1 max-w-[260px] rounded border border-warning/40 bg-warning-soft p-1.5 text-[11px] text-warning-ink">
      <p>{note}</p>
      <div className="mt-1 flex items-center gap-1.5">
        <code className="truncate">{link}</code>
        <button
          type="button"
          onClick={async () => {
            await navigator.clipboard.writeText(link);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          title="Copy link"
          className="shrink-0 rounded border border-border bg-surface p-1 text-muted transition hover:border-accent hover:text-accent"
        >
          {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
        </button>
        <button type="button" onClick={onDismiss} className="shrink-0 text-muted hover:text-ink">
          Done
        </button>
      </div>
    </div>
  );
}

function countIn(granted: string[], registry: AgentInfo[]): number {
  const ids = new Set(registry.map((a) => a.id));
  return granted.filter((id) => ids.has(id)).length;
}

const STATUS_STYLES: Record<ClientRow["status"], string> = {
  active: "bg-positive-soft text-positive-ink",
  suspended: "bg-warning-soft text-warning-ink",
  canceled: "bg-neutral-soft text-muted",
};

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
        className="w-40 rounded border border-border bg-bg px-2 py-1 text-xs text-ink placeholder-muted outline-none focus:border-accent"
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

/** Shown right after a password is created/reset - this is the ONLY moment
 *  the plaintext password is ever available (Supabase Auth only stores a
 *  hash), so it's surfaced here with a copy button and a clear warning. */
function PasswordReveal({ password, onDismiss }: { password: string; onDismiss: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-1.5">
      <code className="rounded border border-warning/40 bg-warning-soft px-2 py-1 text-xs font-medium text-warning-ink">
        {password}
      </code>
      <button
        type="button"
        onClick={async () => {
          await navigator.clipboard.writeText(password);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
        title="Copy password"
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

/** Checkbox picker for one tier (coding agents or AI models) - starts
 *  pre-checked with whatever's already granted in that tier. */
function AgentsForm({
  registry,
  initial,
  busy,
  onCancel,
  onSubmit,
}: {
  registry: AgentInfo[];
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
    <div className="w-56 rounded-md border border-border bg-popover p-2 shadow-md">
      <div className="space-y-1">
        {registry.map((a) => (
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
  const [revealedPasswords, setRevealedPasswords] = useState<Record<string, string>>({});
  const [revealedLinks, setRevealedLinks] = useState<Record<string, { link: string; note: string }>>({});
  const [query, setQuery] = useState("");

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
      setRevealedPasswords((prev) => ({ ...prev, [category]: password }));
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
      setRevealedPasswords((prev) => ({ ...prev, [category]: password }));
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
      setRevealedPasswords((prev) => {
        const next = { ...prev };
        delete next[category];
        return next;
      });
      await load();
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  /** ADM-03: resend or cancel an invite, or send a reset link. */
  async function handleLoginAction(c: ClientRow, action: LoginAction) {
    let email: string | undefined;
    if (action === "cancel_invite") {
      const who = c.invite ? ` for ${c.invite.email}` : "";
      if (!confirm(`Cancel the invite${who}? The "${c.category}" login is removed and the request goes back to the inbox as approved.`)) return;
    }
    if (action === "send_reset_link" && !c.invite) {
      const typed = prompt(`Email to send the "${c.category}" set-password link to. Leave it empty to just get the link.`, "");
      if (typed === null) return;
      email = typed.trim() || undefined;
    }
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/clients/${encodeURIComponent(c.category)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, email }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) throw new Error(json?.error || "That didn't work.");
      if (json.cancelled) {
        setMessage(`Cancelled the invite for "${c.category}". The request is back in the inbox.`);
      } else if (json.emailed) {
        setMessage(`${action === "resend_invite" ? "Invite resent" : "Reset link sent"} to ${json.to}.`);
      } else if (json.link) {
        setRevealedLinks((prev) => ({ ...prev, [c.category]: { link: json.link, note: json.error || "The email didn't go out. Pass this link on." } }));
      }
      await load();
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleFeature(category: string, feature: FeatureId, on: boolean) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/clients/${encodeURIComponent(category)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ features: { [feature]: on } }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) throw new Error(json?.error || "Failed to switch the feature.");
      setMessage(`${FEATURES.find((f) => f.id === feature)!.label} is ${on ? "on" : "off"} for "${category}".`);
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

  async function handleStatusChange(category: string, status: ClientRow["status"]) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/clients/${encodeURIComponent(category)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) throw new Error(json?.error || "Failed to update status.");
      await load();
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const stats = useMemo(() => {
    if (!clients) return null;
    const provisioned = clients.filter((c) => c.provisioned).length;
    const agentsGranted = clients.reduce((sum, c) => sum + countIn(c.allowedAgents, CODING_AGENT_REGISTRY), 0);
    const modelsGranted = clients.reduce((sum, c) => sum + countIn(c.allowedAgents, AGENT_REGISTRY), 0);
    const ownLlmConnected = clients.filter((c) => c.ownLlmConnected).length;
    return { total: clients.length, provisioned, pending: clients.length - provisioned, agentsGranted, modelsGranted, ownLlmConnected };
  }, [clients]);

  const filtered = useMemo(() => {
    if (!clients) return null;
    const q = query.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter((c) => c.brand.toLowerCase().includes(q) || (c.clientId ?? "").toLowerCase().includes(q));
  }, [clients, query]);

  if (error) {
    return <p className="text-sm text-warning">{error}</p>;
  }

  if (!clients || !filtered || !stats) {
    return <SkeletonLines count={5} />;
  }

  // Saves one tier while keeping the client's grants in the other tier.
  function renderTierAccess(client: ClientRow, tier: "coding-agent" | "model", registry: AgentInfo[]) {
    if (!client.provisioned) return <span className="text-muted">—</span>;
    const key = `${client.category}:${tier}`;
    const tierIds = new Set(registry.map((a) => a.id));
    const granted = client.allowedAgents.filter((id) => tierIds.has(id));
    if (agentsFormOpenFor === key) {
      return (
        <AgentsForm
          registry={registry}
          initial={granted}
          busy={busy}
          onCancel={() => setAgentsFormOpenFor(null)}
          onSubmit={(picked) =>
            handleUpdateAgents(client.category, [...client.allowedAgents.filter((id) => !tierIds.has(id)), ...picked])
          }
        />
      );
    }
    const noun = tier === "coding-agent" ? "coding agent" : "AI model";
    return (
      <div>
        <button
          type="button"
          onClick={() => setAgentsFormOpenFor(key)}
          className="flex items-center gap-1 text-xs font-medium text-accent hover:underline"
        >
          <Bot className="h-3.5 w-3.5" />
          {granted.length === 0 ? `No ${noun}s assigned` : `${granted.length} ${noun}${granted.length === 1 ? "" : "s"}`}
        </button>
        {granted.length > 0 && (
          <p className="mt-0.5 max-w-[180px] text-[11px] text-muted">
            {granted.map((id) => registry.find((a) => a.id === id)?.label ?? id).join(", ")}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
        <StatTile label="Categories" value={String(stats.total)} />
        <StatTile label="Provisioned" value={String(stats.provisioned)} accent />
        <StatTile label="Pending setup" value={String(stats.pending)} />
        <StatTile label="Coding agents granted" value={String(stats.agentsGranted)} />
        <StatTile label="AI models granted" value={String(stats.modelsGranted)} />
        <StatTile label="Own LLM connected" value={String(stats.ownLlmConnected)} />
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="relative w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search category or client ID…"
            className="w-full rounded-md border border-border bg-surface py-1.5 pl-8 pr-3 text-xs text-ink placeholder-muted outline-none focus:border-accent"
          />
        </div>
        {message && <p className="text-xs text-muted">{message}</p>}
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
        <table className="w-full border-collapse text-sm">
          <THead>
            <TR>
              <TH className="!px-3">Category</TH>
              <TH className="!px-3">Client ID</TH>
              <TH className="!px-3">Password</TH>
              <TH className="!px-3">Status</TH>
              <TH className="!px-3">Coding agents</TH>
              <TH className="!px-3">AI models</TH>
              <TH className="!px-3" title="Which optional parts of the app this client sees. Staff see all of them (AI models only while they are switched on for the app).">Features</TH>
              <TH className="!px-3">Created</TH>
              <TH className="!px-3 text-right">Actions</TH>
            </TR>
          </THead>
          <TBody>
            {filtered.map((c) => (
              <TR key={c.category} id={`client-${c.category}`} className="scroll-mt-6 transition-colors target:bg-accent/10 hover:bg-bg/60">
                <TD className="!px-3">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent/10 text-xs font-semibold text-accent">
                      {c.brand.slice(0, 1).toUpperCase()}
                    </div>
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-ink">{c.brand}</span>
                        {c.provisioned && <RoleBadge role="client" />}
                        {!c.isDemo && (
                          <span className="rounded-full bg-info-soft px-1.5 py-0.5 text-[10px] font-medium text-info-ink">
                            Real client
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-muted">{c.category}</div>
                    </div>
                  </div>
                </TD>
                <TD className="!px-3 max-w-[180px] text-muted">
                  <div className="truncate" title={c.clientId ?? undefined}>
                    {c.clientId ?? "—"}
                  </div>
                  {c.invite && c.provisioned && (
                    <div className="flex items-center gap-1 truncate text-[11px]" title={`Invited from ${c.invite.fullName}'s access request`}>
                      <Mail className="h-3 w-3 shrink-0" />
                      <span className="truncate">{c.invite.email}</span>
                    </div>
                  )}
                </TD>
                <TD className="!px-3">
                  {!c.provisioned ? (
                    formOpenFor === c.category ? (
                      <PasswordForm
                        busy={busy}
                        confirmLabel="Create"
                        onCancel={() => setFormOpenFor(null)}
                        onSubmit={(password) => handleCreate(c.category, password)}
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setFormOpenFor(c.category)}
                        className="flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        Create login
                      </button>
                    )
                  ) : revealedPasswords[c.category] ? (
                    <PasswordReveal
                      password={revealedPasswords[c.category]}
                      onDismiss={() =>
                        setRevealedPasswords((prev) => {
                          const next = { ...prev };
                          delete next[c.category];
                          return next;
                        })
                      }
                    />
                  ) : formOpenFor === c.category ? (
                    <PasswordForm
                      busy={busy}
                      confirmLabel="Save"
                      onCancel={() => setFormOpenFor(null)}
                      onSubmit={(password) => handleReset(c.category, password)}
                    />
                  ) : (
                    <div className="flex items-center gap-2">
                      <span className="tracking-widest text-muted">••••••••</span>
                      <button
                        type="button"
                        onClick={() => setFormOpenFor(c.category)}
                        title="Reset password"
                        className="flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        Reset
                      </button>
                    </div>
                  )}
                </TD>
                <TD className="!px-3">
                  {c.provisioned ? (
                    <select
                      value={c.status}
                      onChange={(e) => handleStatusChange(c.category, e.target.value as ClientRow["status"])}
                      disabled={busy}
                      className={`rounded-full border-0 px-2 py-0.5 text-xs font-medium outline-none ${STATUS_STYLES[c.status]}`}
                    >
                      <option value="active">Active</option>
                      <option value="suspended">Suspended (can't sign in)</option>
                      <option value="canceled">Canceled (can't sign in)</option>
                    </select>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-neutral-soft px-2 py-0.5 text-xs font-medium text-muted">
                      <Clock3 className="h-3 w-3" />
                      Not set up
                    </span>
                  )}
                  {loginStateLine(c) && (
                    <p className={`mt-0.5 text-[11px] ${c.loginState === "invited" ? "text-warning-ink" : "text-muted"}`}>{loginStateLine(c)}</p>
                  )}
                </TD>
                <TD className="!px-3">
                  {renderTierAccess(c, "coding-agent", CODING_AGENT_REGISTRY)}
                </TD>
                <TD className="!px-3">
                  {renderTierAccess(c, "model", AGENT_REGISTRY)}
                  {c.ownLlmConnected && (
                    <span className="ml-2 inline-flex items-center rounded-full bg-positive-soft px-1.5 py-0.5 text-[10px] font-medium text-positive-ink">
                      Own key
                    </span>
                  )}
                </TD>
                <TD className="!px-3">
                  <div className="flex max-w-[220px] flex-wrap gap-1" role="group" aria-label={`Features for ${c.brand}`}>
                    {FEATURES.filter((f) => f.id !== "ai_models" || AI_MODELS_VISIBLE).map((f) => {
                      const on = c.features?.[f.id] ?? false;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          disabled={busy}
                          onClick={() => handleFeature(c.category, f.id, !on)}
                          aria-pressed={on}
                          title={`${f.label} is ${on ? "on" : "off"} for this client. Click to turn it ${on ? "off" : "on"}.`}
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition disabled:opacity-50 ${
                            on ? "border-accent bg-accent-soft text-accent" : "border-border bg-bg text-caption line-through hover:text-ink"
                          }`}
                        >
                          {f.label}
                        </button>
                      );
                    })}
                  </div>
                </TD>
                <TD className="!px-3 text-muted">{c.createdAt ? new Date(c.createdAt).toLocaleDateString() : "—"}</TD>
                <TD className="!px-3">
                  <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                    {c.loginActions.includes("resend_invite") && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleLoginAction(c, "resend_invite")}
                        className="flex items-center gap-1 text-xs font-medium text-accent hover:underline disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        Resend invite
                      </button>
                    )}
                    {c.loginActions.includes("cancel_invite") && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleLoginAction(c, "cancel_invite")}
                        className="flex items-center gap-1 text-xs text-muted transition hover:text-warning disabled:opacity-50"
                      >
                        <X className="h-3.5 w-3.5" />
                        Cancel invite
                      </button>
                    )}
                    {c.loginActions.includes("send_reset_link") && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleLoginAction(c, "send_reset_link")}
                        title={c.invite ? `Email ${c.invite.email} a link to set a new password` : "Email a link to set a new password"}
                        className="flex items-center gap-1 text-xs font-medium text-accent hover:underline disabled:opacity-50"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        Send reset link
                      </button>
                    )}
                    {c.provisioned && !c.loginActions.includes("cancel_invite") && (
                      <button
                        type="button"
                        onClick={() => handleRemove(c.category)}
                        className="flex items-center gap-1 text-xs text-muted transition hover:text-warning"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    )}
                  </div>
                  {revealedLinks[c.category] && (
                    <div className="flex justify-end">
                      <LinkReveal
                        link={revealedLinks[c.category].link}
                        note={revealedLinks[c.category].note}
                        onDismiss={() =>
                          setRevealedLinks((prev) => {
                            const next = { ...prev };
                            delete next[c.category];
                            return next;
                          })
                        }
                      />
                    </div>
                  )}
                </TD>
              </TR>
            ))}
          </TBody>
        </table>
        {filtered.length === 0 && (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <Users className="h-6 w-6 text-muted" />
            <p className="text-sm text-muted">No categories match "{query}".</p>
          </div>
        )}
      </div>
    </div>
  );
}
