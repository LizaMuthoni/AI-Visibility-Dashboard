"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { Folder, FileText, History, Plus, ListChecks, Bot, BarChart3 } from "lucide-react";
import ContextManagerChat from "./ContextManagerChat";
import ConnectToolsPanel from "./ConnectToolsPanel";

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
  id: string;
  name: string;
  created_at: string;
}

interface DocumentItem {
  domain: string;
  url: string;
  session_id: string;
}

export default function ContextManagerHarness({ category, brand }: { category: string; brand: string }) {
  const [recent, setRecent] = useState<RecentSession[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [initialMessages, setInitialMessages] = useState<ChatMessage[]>([]);
  const [loadingRecent, setLoadingRecent] = useState(true);
  // Only bumped on "New chat" / opening a different past session, so the
  // chat component does NOT remount (and lose its in-progress messages)
  // when a brand-new conversation gets its first server-assigned sessionId.
  const [chatKey, setChatKey] = useState(0);
  const [addingProject, setAddingProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [buildAgentMsg, setBuildAgentMsg] = useState<string | null>(null);

  const loadRecent = useCallback(() => {
    setLoadingRecent(true);
    fetch(`/api/context-manager/sessions?category=${encodeURIComponent(category)}`)
      .then((res) => res.json())
      .then((json) => setRecent(json?.sessions ?? []))
      .catch(() => setRecent([]))
      .finally(() => setLoadingRecent(false));
  }, [category]);

  const loadProjects = useCallback(() => {
    fetch(`/api/context-manager/projects?category=${encodeURIComponent(category)}`)
      .then((res) => res.json())
      .then((json) => setProjects(json?.projects ?? []))
      .catch(() => setProjects([]));
  }, [category]);

  const loadDocuments = useCallback(() => {
    fetch(`/api/context-manager/documents?category=${encodeURIComponent(category)}`)
      .then((res) => res.json())
      .then((json) => setDocuments(json?.documents ?? []))
      .catch(() => setDocuments([]));
  }, [category]);

  useEffect(() => {
    setActiveSessionId(null);
    setInitialMessages([]);
    setChatKey((k) => k + 1);
    loadRecent();
    loadProjects();
    loadDocuments();
  }, [category, loadRecent, loadProjects, loadDocuments]);

  function handleNewChat() {
    setActiveSessionId(null);
    setInitialMessages([]);
    setChatKey((k) => k + 1);
  }

  async function handleOpenSession(id: string) {
    if (id === activeSessionId) return;
    const res = await fetch(`/api/context-manager/sessions/${id}`);
    const json = await res.json();
    setInitialMessages(json?.messages ?? []);
    setActiveSessionId(id);
    setChatKey((k) => k + 1);
  }

  function handleSessionCreated(id: string) {
    setActiveSessionId(id);
    loadRecent();
    loadDocuments();
  }

  async function handleCreateProject() {
    const name = newProjectName.trim();
    if (!name) return;
    const res = await fetch("/api/context-manager/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category, name }),
    });
    if (res.ok) {
      setNewProjectName("");
      setAddingProject(false);
      loadProjects();
    }
  }

  function handleBuildAgent() {
    setBuildAgentMsg("Building custom agents is coming soon.");
    setTimeout(() => setBuildAgentMsg(null), 4000);
  }

  return (
    <div className="flex h-[calc(100vh-160px)] flex-col">
      <ConnectToolsPanel category={category} />

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[240px_1fr]">
        <aside className="flex flex-col gap-5 overflow-y-auto rounded-lg border border-border bg-surface p-4">
          <button
            type="button"
            onClick={handleNewChat}
            className="flex items-center justify-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-ink transition hover:bg-accent/90"
          >
            <Plus className="h-4 w-4" />
            New chat
          </button>

          <Link
            href={`/analytics?category=${encodeURIComponent(category)}`}
            className="flex items-center justify-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-ink transition hover:border-accent hover:text-accent"
          >
            <BarChart3 className="h-4 w-4" />
            Analytics
          </Link>

          <div>
            <div className="mb-2 flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
                <Folder className="h-3.5 w-3.5" />
                Projects
              </div>
              <button
                type="button"
                onClick={() => setAddingProject((v) => !v)}
                className="text-muted transition hover:text-accent"
                aria-label="New project"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
            {addingProject && (
              <div className="mb-2 flex gap-1 px-2">
                <input
                  autoFocus
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleCreateProject()}
                  placeholder="Project name"
                  className="min-w-0 flex-1 rounded border border-border bg-bg px-2 py-1 text-xs text-ink placeholder-muted focus:border-accent focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleCreateProject}
                  className="rounded bg-accent px-2 py-1 text-xs font-medium text-accent-ink hover:bg-accent/90"
                >
                  Add
                </button>
              </div>
            )}
            {projects.length === 0 ? (
              <p className="px-2 text-xs text-muted">No projects for {brand} yet.</p>
            ) : (
              <div className="space-y-0.5">
                {projects.map((p) => (
                  <div key={p.id} className="truncate rounded px-2 py-1.5 text-sm text-ink" title={p.name}>
                    {p.name}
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

          <div>
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
              <FileText className="h-3.5 w-3.5" />
              Documents
            </div>
            {documents.length === 0 ? (
              <p className="px-2 text-xs text-muted">No documents yet - ask a question to pull some in.</p>
            ) : (
              <div className="space-y-0.5">
                {documents.slice(0, 8).map((d) => (
                  <div key={d.domain} className="truncate rounded px-2 py-1.5 text-xs text-muted" title={d.url}>
                    {d.domain}
                  </div>
                ))}
              </div>
            )}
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

        <div className="flex min-h-0 flex-col gap-2">
          <div className="min-h-0 flex-1">
            <ContextManagerChat
              key={chatKey}
              category={category}
              brand={brand}
              sessionId={activeSessionId}
              initialMessages={initialMessages}
              onSessionCreated={handleSessionCreated}
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAddingProject(true)}
              className="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-medium text-ink transition hover:border-accent hover:text-accent"
            >
              <Folder className="h-3.5 w-3.5" />
              Create Project
            </button>
            <button
              type="button"
              onClick={handleBuildAgent}
              className="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-medium text-ink transition hover:border-accent hover:text-accent"
            >
              <Bot className="h-3.5 w-3.5" />
              Build Agent
            </button>
            {buildAgentMsg && <span className="text-xs text-muted">{buildAgentMsg}</span>}
          </div>
        </div>
      </div>
    </div>
  );
}

