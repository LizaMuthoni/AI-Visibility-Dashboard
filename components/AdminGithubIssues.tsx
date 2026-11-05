"use client";

import { useEffect, useState } from "react";
import { GitBranch, Loader2, ExternalLink } from "lucide-react";

interface FixRow {
  id: number;
  title: string;
  action: string;
  status: string;
  issue_url: string | null;
}

interface CategoryGroup {
  category: string;
  brand: string;
  fixes: FixRow[];
}

/** Admin-only view of every fix pushed to GitHub as an issue, across every
 *  category - moved here from the client-facing Fix list (which only ever
 *  linked out to the real repo, not something a client should navigate
 *  to). Also lets an admin create an issue for any fix that doesn't have
 *  one yet, picked from a dropdown instead of hunting through each
 *  category's own Fix list. */
export default function AdminGithubIssues() {
  const [groups, setGroups] = useState<CategoryGroup[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>("");
  const [selectedFixTitle, setSelectedFixTitle] = useState<string>("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  function load() {
    fetch("/api/admin/github-issues")
      .then((res) => res.json())
      .then((json) => {
        if (!json.ok) {
          setError(json.error || "Failed to load");
          return;
        }
        setGroups(json.categories);
        if (!selectedCategory && json.categories?.[0]) setSelectedCategory(json.categories[0].category);
      })
      .catch((err) => setError(err.message));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const currentGroup = groups?.find((g) => g.category === selectedCategory) ?? null;
  const unissuedFixes = currentGroup?.fixes.filter((f) => !f.issue_url) ?? [];
  const issuedFixes = (groups ?? []).flatMap((g) => g.fixes.filter((f) => f.issue_url).map((f) => ({ ...f, category: g.category, brand: g.brand })));

  async function handleCreate() {
    if (!selectedCategory || !selectedFixTitle) return;
    const fix = currentGroup?.fixes.find((f) => f.title === selectedFixTitle);
    setCreating(true);
    setCreateError(null);
    try {
      const res = await fetch("/api/admin/github-issues", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: selectedCategory, fixTitle: selectedFixTitle, action: fix?.action ?? "" }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setCreateError(json?.error || "Failed to create issue");
        return;
      }
      setSelectedFixTitle("");
      load();
    } catch (err) {
      setCreateError((err as Error).message);
    } finally {
      setCreating(false);
    }
  }

  if (error) return <p className="text-sm text-warning">{error}</p>;
  if (!groups) return <p className="text-sm text-muted">Loading…</p>;

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-border bg-surface p-4">
        <h2 className="mb-3 text-sm font-semibold text-ink">Create an issue</h2>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted">Category</label>
            <select
              value={selectedCategory}
              onChange={(e) => {
                setSelectedCategory(e.target.value);
                setSelectedFixTitle("");
              }}
              className="rounded-md border border-border bg-bg px-2.5 py-1.5 text-sm text-ink outline-none focus:border-accent"
            >
              {groups.map((g) => (
                <option key={g.category} value={g.category}>
                  {g.brand}
                </option>
              ))}
            </select>
          </div>
          <div className="min-w-[260px] space-y-1">
            <label className="text-xs font-medium text-muted">Fix (without an issue yet)</label>
            <select
              value={selectedFixTitle}
              onChange={(e) => setSelectedFixTitle(e.target.value)}
              className="w-full rounded-md border border-border bg-bg px-2.5 py-1.5 text-sm text-ink outline-none focus:border-accent"
            >
              <option value="">Select a fix…</option>
              {unissuedFixes.map((f) => (
                <option key={f.id} value={f.title}>
                  {f.title}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={handleCreate}
            disabled={!selectedFixTitle || creating}
            className="flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink transition hover:bg-accent/90 disabled:opacity-50"
          >
            {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <GitBranch className="h-3.5 w-3.5" />}
            {creating ? "Creating…" : "Create GitHub issue"}
          </button>
        </div>
        {unissuedFixes.length === 0 && currentGroup && (
          <p className="mt-2 text-xs text-muted">Every fix in {currentGroup.brand} already has an issue.</p>
        )}
        {createError && <p className="mt-2 text-xs text-warning">{createError}</p>}
      </div>

      <div className="rounded-lg border border-border bg-surface p-4">
        <h2 className="mb-3 text-sm font-semibold text-ink">Pushed to GitHub ({issuedFixes.length})</h2>
        {issuedFixes.length === 0 ? (
          <p className="text-xs text-muted">No fixes have been pushed to GitHub yet.</p>
        ) : (
          <div className="divide-y divide-border">
            {issuedFixes.map((f) => (
              <div key={`${f.category}-${f.id}`} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <div className="truncate text-sm text-ink">{f.title}</div>
                  <div className="text-[11px] text-muted">
                    {f.brand} · {f.status}
                  </div>
                </div>
                <a
                  href={f.issue_url!}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="flex shrink-0 items-center gap-1 text-xs font-medium text-accent hover:underline"
                >
                  View on GitHub <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
