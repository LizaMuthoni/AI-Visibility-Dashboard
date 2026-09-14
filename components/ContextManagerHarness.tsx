"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { Folder, FileText, History, Plus, ListChecks } from "lucide-react";
import ContextManagerChat from "./ContextManagerChat";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  sources?: { session_id: string; agent: string }[];
}

interface RecentSession {
  id: string;
  title: string;
  updated_at: string;
}

interface ProjectItem {
  slug: string;
  brand: string;
}

interface DocumentItem {
  domain: string;
  tag?: string | null;
}

export default function ContextManagerHarness({
  category,
  brand,
  projects,
  documents,
}: {
  category: string;
  brand: string;
  projects: ProjectItem[];
  documents: DocumentItem[];
}) {
  const [recent, setRecent] = useState<RecentSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [initialMessages, setInitialMessages] = useState<ChatMessage[]>([]);
  const [loadingRecent, setLoadingRecent] = useState(true);

  const loadRecent = useCallback(() => {
    setLoadingRecent(true);
    fetch(`/api/context-manager/sessions?category=${encodeURIComponent(category)}`)
      .then((res) => res.json())
      .then((json) => setRecent(json?.sessions ?? []))
      .catch(() => setRecent([]))
      .finally(() => setLoadingRecent(false));
  }, [category]);

  useEffect(() => {
    setActiveSessionId(null);
    setInitialMessages([]);
    loadRecent();
  }, [category, loadRecent]);

  function handleNewChat() {
    setActiveSessionId(null);
    setInitialMessages([]);
  }

  async function handleOpenSession(id: string) {
    if (id === activeSessionId) return;
    const res = await fetch(`/api/context-manager/sessions/${id}`);
    const json = await res.json();
    setInitialMessages(json?.messages ?? []);
    setActiveSessionId(id);
  }

  function handleSessionCreated(id: string) {
    setActiveSessionId(id);
    loadRecent();
  }

  return (
    <div className="grid h-[calc(100vh-160px)] grid-cols-1 gap-4 lg:grid-cols-[240px_1fr]">
      <aside className="flex flex-col gap-5 overflow-y-auto rounded-lg border border-border bg-surface p-4">
        <button
          type="button"
          onClick={handleNewChat}
          className="flex items-center justify-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm font-medium text-white transition hover:bg-accent/90"
        >
          <Plus className="h-4 w-4" />
          New chat
        </button>

        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
            <Folder className="h-3.5 w-3.5" />
            Projects
          </div>
          <div className="space-y-0.5">
            {projects.map((p) => (
              <Link
                key={p.slug}
                href={`/context-manager?category=${p.slug}`}
                className={`block truncate rounded px-2 py-1.5 text-sm transition-colors ${
                  p.slug === category ? "bg-accent-soft font-medium text-accent" : "text-ink hover:bg-bg"
                }`}
              >
                {p.brand}
              </Link>
            ))}
          </div>
        </div>

        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
            <FileText className="h-3.5 w-3.5" />
            Documents
          </div>
          {documents.length === 0 ? (
            <p className="px-2 text-xs text-muted">No sources read yet.</p>
          ) : (
            <div className="space-y-0.5">
              {documents.slice(0, 8).map((d) => (
                <div key={d.domain} className="truncate rounded px-2 py-1.5 text-xs text-muted" title={d.domain}>
                  {d.domain}
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
            <ListChecks className="h-3.5 w-3.5" />
            Sheets
          </div>
          <p className="px-2 text-xs text-muted">No sheets for {brand} yet.</p>
        </div>

        <div className="flex-1">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
            <History className="h-3.5 w-3.5" />
            Recent
          </div>
          {loadingRecent ? (
            <p className="px-2 text-xs text-muted">Loading…</p>
          ) : recent.length === 0 ? (
            <p className="px-2 text-xs text-muted">No past chats for {brand} yet.</p>
          ) : (
            <div className="space-y-0.5">
              {recent.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => handleOpenSession(r.id)}
                  className={`block w-full truncate rounded px-2 py-1.5 text-left text-sm transition-colors ${
                    r.id === activeSessionId ? "bg-accent-soft font-medium text-accent" : "text-ink hover:bg-bg"
                  }`}
                  title={r.title}
                >
                  {r.title}
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>

      <ContextManagerChat
        key={activeSessionId ?? "new"}
        category={category}
        brand={brand}
        sessionId={activeSessionId}
        initialMessages={initialMessages}
        onSessionCreated={handleSessionCreated}
      />
    </div>
  );
}
