"use client";

import { useEffect, useMemo, useState } from "react";
import { UserPlus, Trash2, Search, Users, KeyRound, Copy, Check, ShieldCheck } from "lucide-react";
import { THead, TBody, TR, TH, TD } from "./Table";
import { SkeletonLines } from "./Skeleton";
import StatTile from "./StatTile";
import { TEAM_ROLES, teamRoleLabel, type TeamAuthRole } from "@/lib/auth/roles";

interface TeamMember {
  id: string;
  name: string;
  email: string;
  roleTitle: string;
  status: "active" | "invited" | "suspended";
  authUserId: string | null;
  authRole: TeamAuthRole;
  createdAt: string;
}

const STATUS_STYLES: Record<TeamMember["status"], string> = {
  active: "bg-positive-soft text-positive-ink",
  invited: "bg-warning-soft text-warning-ink",
  suspended: "bg-neutral-soft text-muted",
};

/** A random 16-character password without look-alike characters (no 0/O, 1/l/I). */
function generatePassword(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const bytes = new Uint32Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

const roleDescription = (role: TeamAuthRole) => TEAM_ROLES.find((r) => r.id === role)?.description ?? "";

/** The login type, with a plain sentence under it on what that login can do. */
function RolePicker({ value, onChange }: { value: TeamAuthRole; onChange: (role: TeamAuthRole) => void }) {
  return (
    <div className="flex flex-col gap-1">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as TeamAuthRole)}
        aria-label="Login type"
        className="rounded border border-border bg-bg px-1.5 py-1 text-xs text-ink outline-none focus:border-accent"
      >
        {TEAM_ROLES.map((r) => (
          <option key={r.id} value={r.id}>
            {r.label}
          </option>
        ))}
      </select>
      <p className="max-w-[16rem] text-[11px] leading-snug text-muted">{roleDescription(value)}</p>
    </div>
  );
}

/** Inline password entry used for both "create login" and "reset password" -
 *  includes the login type picker only when creating (role is locked
 *  in afterward, changed separately via the Role column). */
function PasswordForm({
  busy,
  confirmLabel,
  showRolePicker,
  onCancel,
  onSubmit,
}: {
  busy: boolean;
  confirmLabel: string;
  showRolePicker: boolean;
  onCancel: () => void;
  onSubmit: (password: string, authRole: TeamAuthRole) => void;
}) {
  const [password, setPassword] = useState("");
  const [authRole, setAuthRole] = useState<TeamAuthRole>("team");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(password, authRole);
      }}
      className="flex flex-wrap items-start gap-1.5"
    >
      <input
        autoFocus
        type="text"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="Password (min 8 chars)"
        className="w-36 rounded border border-border bg-bg px-2 py-1 text-xs text-ink placeholder-muted outline-none focus:border-accent"
      />
      <button
        type="button"
        onClick={() => setPassword(generatePassword())}
        className="rounded border border-border px-2 py-1 text-xs text-ink hover:bg-bg"
      >
        Generate
      </button>
      {showRolePicker && <RolePicker value={authRole} onChange={setAuthRole} />}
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

/** Shown right after a login is created/reset - the only moment the
 *  plaintext password is ever available (Supabase Auth only stores a hash). */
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

function AddMemberForm({
  busy,
  onCancel,
  onSubmit,
}: {
  busy: boolean;
  onCancel: () => void;
  onSubmit: (name: string, email: string, roleTitle: string, password: string, authRole: TeamAuthRole) => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [roleTitle, setRoleTitle] = useState("Member");
  const [password, setPassword] = useState("");
  const [authRole, setAuthRole] = useState<TeamAuthRole>("team");
  const createsLogin = password.length >= 8;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(name, email, roleTitle, password, authRole);
      }}
      className="flex flex-wrap items-start gap-2 rounded-lg border border-border bg-bg p-3"
    >
      <input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Full name"
        className="w-40 rounded border border-border bg-surface px-2 py-1.5 text-xs text-ink placeholder-muted outline-none focus:border-accent"
      />
      <input
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="Email"
        className="w-52 rounded border border-border bg-surface px-2 py-1.5 text-xs text-ink placeholder-muted outline-none focus:border-accent"
      />
      <input
        value={roleTitle}
        onChange={(e) => setRoleTitle(e.target.value)}
        placeholder="Job title (e.g. Analyst)"
        className="w-36 rounded border border-border bg-surface px-2 py-1.5 text-xs text-ink placeholder-muted outline-none focus:border-accent"
      />
      <RolePicker value={authRole} onChange={setAuthRole} />
      <input
        type="text"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="Password (blank = no login yet)"
        className="w-52 rounded border border-border bg-surface px-2 py-1.5 text-xs text-ink placeholder-muted outline-none focus:border-accent"
      />
      <button
        type="button"
        onClick={() => setPassword(generatePassword())}
        className="rounded border border-border px-2 py-1.5 text-xs text-ink hover:bg-surface"
      >
        Generate
      </button>
      <button
        type="submit"
        disabled={busy || !name.trim() || !email.trim() || (password.length > 0 && !createsLogin)}
        className="rounded bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink transition hover:bg-accent/90 disabled:opacity-50"
      >
        {createsLogin ? "Add and create login" : "Add member"}
      </button>
      <button type="button" onClick={onCancel} className="text-xs text-muted hover:text-ink">
        Cancel
      </button>
    </form>
  );
}

export default function AdminTeamTable() {
  const [members, setMembers] = useState<TeamMember[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [formOpenFor, setFormOpenFor] = useState<string | null>(null);
  const [revealedPasswords, setRevealedPasswords] = useState<Record<string, string>>({});

  async function load() {
    const res = await fetch("/api/admin/team");
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.ok === false) {
      setError(json?.error || "Failed to load the team roster.");
      return;
    }
    setMembers(json.members);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleAdd(name: string, email: string, roleTitle: string, password: string, authRole: TeamAuthRole) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, roleTitle }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) throw new Error(json?.error || "Failed to add the team member.");
      setAddOpen(false);
      // One step: with a password, create the login straight away and show it once.
      if (password.length >= 8 && json.member?.id) {
        const id = json.member.id as string;
        const loginRes = await fetch(`/api/admin/team/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password, authRole }),
        });
        const loginJson = await loginRes.json().catch(() => ({}));
        if (!loginRes.ok || loginJson?.ok === false) {
          setMessage(`${name} was added, but the login failed: ${loginJson?.error || "unknown error"}. Use Create login to try again.`);
        } else {
          setRevealedPasswords((prev) => ({ ...prev, [id]: password }));
        }
      }
      await load();
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleStatusChange(id: string, status: TeamMember["status"]) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/team/${id}`, {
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

  async function handleRemove(id: string, name: string) {
    if (!confirm(`Remove ${name} from the team roster?`)) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/team/${id}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) throw new Error(json?.error || "Failed to remove the team member.");
      await load();
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSetPassword(id: string, password: string, authRole: TeamAuthRole) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/team/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, authRole }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) throw new Error(json?.error || "Failed to set the password.");
      setRevealedPasswords((prev) => ({ ...prev, [id]: password }));
      setFormOpenFor(null);
      await load();
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRoleChange(id: string, authRole: TeamAuthRole) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/team/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ authRole }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) throw new Error(json?.error || "Failed to update role.");
      await load();
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const stats = useMemo(() => {
    if (!members) return null;
    return {
      total: members.length,
      active: members.filter((m) => m.status === "active").length,
      invited: members.filter((m) => m.status === "invited").length,
      provisioned: members.filter((m) => m.authUserId).length,
    };
  }, [members]);

  const filtered = useMemo(() => {
    if (!members) return null;
    const q = query.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) => m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q) || m.roleTitle.toLowerCase().includes(q));
  }, [members, query]);

  if (error) return <p className="text-sm text-warning">{error}</p>;
  if (!members || !filtered || !stats) return <SkeletonLines count={5} />;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Team members" value={String(stats.total)} />
        <StatTile label="Active" value={String(stats.active)} accent />
        <StatTile label="Invited" value={String(stats.invited)} />
        <StatTile label="Logins provisioned" value={String(stats.provisioned)} />
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="relative w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, email, or role…"
            className="w-full rounded-md border border-border bg-surface py-1.5 pl-8 pr-3 text-xs text-ink placeholder-muted outline-none focus:border-accent"
          />
        </div>
        <div className="flex items-center gap-3">
          {message && <p className="text-xs text-warning">{message}</p>}
          {!addOpen && (
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink transition hover:bg-accent/90"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Add team member
            </button>
          )}
        </div>
      </div>

      {addOpen && <AddMemberForm busy={busy} onCancel={() => setAddOpen(false)} onSubmit={handleAdd} />}

      <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
        <table className="w-full border-collapse text-sm">
          <THead>
            <TR>
              <TH className="!px-3">Name</TH>
              <TH className="!px-3">Email</TH>
              <TH className="!px-3">Role</TH>
              <TH className="!px-3">Access</TH>
              <TH className="!px-3">Login</TH>
              <TH className="!px-3">Status</TH>
              <TH className="!px-3">Joined</TH>
              <TH className="!px-3 text-right">Actions</TH>
            </TR>
          </THead>
          <TBody>
            {filtered.map((m) => (
              <TR key={m.id} className="transition-colors hover:bg-bg/60">
                <TD className="!px-3">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent/10 text-xs font-semibold text-accent">
                      {m.name.slice(0, 1).toUpperCase()}
                    </div>
                    <span className="font-medium text-ink">{m.name}</span>
                  </div>
                </TD>
                <TD className="!px-3 text-muted">{m.email}</TD>
                <TD className="!px-3 text-ink">{m.roleTitle}</TD>
                <TD className="!px-3">
                  {m.authUserId ? (
                    <select
                      value={m.authRole}
                      onChange={(e) => handleRoleChange(m.id, e.target.value as TeamAuthRole)}
                      disabled={busy}
                      title={roleDescription(m.authRole)}
                      aria-label={`Login type for ${m.name}: ${teamRoleLabel(m.authRole)}`}
                      className={`rounded-full border-0 px-2 py-0.5 text-xs font-medium outline-none ${
                        m.authRole === "admin"
                          ? "bg-accent/15 text-accent"
                          : m.authRole === "viewer"
                          ? "bg-warning/20 text-warning-ink"
                          : "bg-neutral-soft text-muted"
                      }`}
                    >
                      {TEAM_ROLES.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="text-xs text-muted">—</span>
                  )}
                </TD>
                <TD className="!px-3">
                  {revealedPasswords[m.id] ? (
                    <PasswordReveal
                      password={revealedPasswords[m.id]}
                      onDismiss={() =>
                        setRevealedPasswords((prev) => {
                          const next = { ...prev };
                          delete next[m.id];
                          return next;
                        })
                      }
                    />
                  ) : formOpenFor === m.id ? (
                    <PasswordForm
                      busy={busy}
                      confirmLabel={m.authUserId ? "Reset" : "Create"}
                      showRolePicker={!m.authUserId}
                      onCancel={() => setFormOpenFor(null)}
                      onSubmit={(password, authRole) => handleSetPassword(m.id, password, authRole)}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setFormOpenFor(m.id)}
                      className="flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                    >
                      {m.authUserId ? <KeyRound className="h-3.5 w-3.5" /> : <ShieldCheck className="h-3.5 w-3.5" />}
                      {m.authUserId ? "Reset password" : "Create login"}
                    </button>
                  )}
                </TD>
                <TD className="!px-3">
                  <select
                    value={m.status}
                    onChange={(e) => handleStatusChange(m.id, e.target.value as TeamMember["status"])}
                    disabled={busy}
                    className={`rounded-full border-0 px-2 py-0.5 text-xs font-medium outline-none ${STATUS_STYLES[m.status]}`}
                  >
                    <option value="active">Active</option>
                    <option value="invited">Invited</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </TD>
                <TD className="!px-3 text-muted">{new Date(m.createdAt).toLocaleDateString()}</TD>
                <TD className="!px-3">
                  <div className="flex items-center justify-end">
                    <button
                      type="button"
                      onClick={() => handleRemove(m.id, m.name)}
                      className="flex items-center gap-1 text-xs text-muted transition hover:text-warning"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  </div>
                </TD>
              </TR>
            ))}
          </TBody>
        </table>
        {filtered.length === 0 && (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <Users className="h-6 w-6 text-muted" />
            <p className="text-sm text-muted">{members.length === 0 ? "No team members yet." : `No matches for "${query}".`}</p>
          </div>
        )}
      </div>
    </div>
  );
}
