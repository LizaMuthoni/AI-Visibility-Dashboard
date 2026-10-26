"use client";

import { useEffect, useMemo, useState } from "react";
import { UserPlus, Trash2, Search, Users } from "lucide-react";
import { THead, TBody, TR, TH, TD } from "./Table";
import { SkeletonLines } from "./Skeleton";
import StatTile from "./StatTile";
import RoleBadge from "./RoleBadge";

interface TeamMember {
  id: string;
  name: string;
  email: string;
  roleTitle: string;
  status: "active" | "invited" | "suspended";
  createdAt: string;
}

const STATUS_STYLES: Record<TeamMember["status"], string> = {
  active: "bg-positive-soft text-positive-ink",
  invited: "bg-warning-soft text-warning-ink",
  suspended: "bg-neutral-soft text-muted",
};

function AddMemberForm({ busy, onCancel, onSubmit }: { busy: boolean; onCancel: () => void; onSubmit: (name: string, email: string, roleTitle: string) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [roleTitle, setRoleTitle] = useState("Member");

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(name, email, roleTitle);
      }}
      className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-bg p-3"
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
        placeholder="Role (e.g. Analyst)"
        className="w-36 rounded border border-border bg-surface px-2 py-1.5 text-xs text-ink placeholder-muted outline-none focus:border-accent"
      />
      <button
        type="submit"
        disabled={busy || !name.trim() || !email.trim()}
        className="rounded bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink transition hover:bg-accent/90 disabled:opacity-50"
      >
        Add member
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

  async function handleAdd(name: string, email: string, roleTitle: string) {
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

  const stats = useMemo(() => {
    if (!members) return null;
    return {
      total: members.length,
      active: members.filter((m) => m.status === "active").length,
      invited: members.filter((m) => m.status === "invited").length,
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
      <div className="grid grid-cols-3 gap-3">
        <StatTile label="Team members" value={String(stats.total)} />
        <StatTile label="Active" value={String(stats.active)} accent />
        <StatTile label="Invited" value={String(stats.invited)} />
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
              <TH className="!px-3">Tag</TH>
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
                  <RoleBadge role="team" />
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
