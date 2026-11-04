"use client";

import { useEffect, useState, useCallback, type ComponentType } from "react";
import {
  Folder,
  FileText,
  History,
  Plus,
  ListChecks,
  Bot,
  BarChart3,
  Layers,
  Sparkles,
  LayoutGrid,
  ChevronDown,
  Radar,
  TrendingUp,
  Wrench,
  Pin,
} from "lucide-react";
import ContextManagerChat from "./ContextManagerChat";
import ConnectToolsPanel from "./ConnectToolsPanel";
import AnalyticsView from "./AnalyticsView";
import { SkeletonLines } from "./Skeleton";
import { AGENT_REGISTRY } from "@/lib/agents";

const ANALYTICS_SECTIONS: { id: string; label: string; icon: ComponentType<{ className?: string }> }[] = [
  { id: "answer-engine-insights", label: "Answer engine insights", icon: Radar },
  { id: "agent-analytics", label: "Agent analytics", icon: Bot },
  { id: "visibility-trends", label: "Visibility trends", icon: TrendingUp },
  { id: "pages-analytics", label: "Pages", icon: FileText },
  { id: "vertical-breakdown", label: "Vertical breakdown", icon: Layers },
  { id: "fix-progress", label: "Fix progress", icon: Wrench },
  { id: "dashboards-analytics", label: "Dashboards", icon: Pin },
];

const EXAMPLE_PROMPTS: { label: string; prompt: string }[] = [
  { label: "Overall visibility", prompt: "Summarize this category's overall visibility and the key headline stats." },
  { label: "Agent differences", prompt: "Which AI coding agents have sessions here, and how do their recommendations differ?" },
  { label: "Losing questions", prompt: "What buyer questions are being asked, and which one is the brand losing?" },
  { label: "Competitor gains", prompt: "Which competitors are gaining ground, and how do they compare to the brand?" },
  { label: "Top cited sources", prompt: "What sources/domains do agents cite most often when answering?" },
  { label: "Top fixes", prompt: "What are the top prioritized fixes to improve visibility here?" },
];

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  sources?: { session_id: string; agent: string }[];
}

interface RecentSession {
  id: string;
  title: string;
  updated_at: string;
  preview?: string | null;
}

interface RecentStats {
  total: number;
  thisWeek: number;
  mostActive: string | null;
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

interface TechStackItem {
  vertical: string;
  label: string;
  vendor: string;
  role: "brand" | "competitor";
  first_pct: number;
  n_sessions: number;
}

/** Collapsible sidebar section - keeps Projects/Sheets/Documents/Tech Stack/
 *  Recent tidy instead of all permanently expanded. */
function SidebarSection({
  icon: Icon,
  title,
  action,
  defaultOpen = true,
  flex,
  children,
}: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  action?: React.ReactNode;
  defaultOpen?: boolean;
  flex?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={flex ? "flex min-h-0 flex-1 flex-col" : ""}>
      <div className="mb-2 flex items-center justify-between gap-1.5">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted transition hover:text-ink"
        >
          <Icon className="h-3.5 w-3.5" />
          {title}
          <ChevronDown className={`h-3 w-3 transition-transform ${open ? "" : "-rotate-90"}`} />
        </button>
        {action}
      </div>
      {open && (flex ? <div className="min-h-0 flex-1 overflow-y-auto">{children}</div> : children)}
    </div>
  );
}

export default function ContextManagerHarness({ category, brand }: { category: string; brand: string }) {
  const [view, setView] = useState<"workspace" | "analytics">("workspace");
  const [recent, setRecent] = useState<RecentSession[]>([]);
  const [recentStats, setRecentStats] = useState<RecentStats>({ total: 0, thisWeek: 0, mostActive: null });
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [techStack, setTechStack] = useState<TechStackItem[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [initialMessages, setInitialMessages] = useState<ChatMessage[]>([]);
  const [loadingRecent, setLoadingRecent] = useState(true);
  // Only bumped on "New chat" / opening a different past session, so the
  // chat component does NOT remount (and lose its in-progress messages)
  // when a brand-new conversation gets its first server-assigned sessionId.
  const [chatKey, setChatKey] = useState(0);
  const [addingProject, setAddingProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [buildAgentOpen, setBuildAgentOpen] = useState(false);
  const [buildAgentMsg, setBuildAgentMsg] = useState<string | null>(null);
  const [agentName, setAgentName] = useState("");
  const [agentPersona, setAgentPersona] = useState("");
  const [agentModel, setAgentModel] = useState("");
  const [agentLoading, setAgentLoading] = useState(false);
  const [agentSaving, setAgentSaving] = useState(false);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);

  const loadRecent = useCallback(() => {
    setLoadingRecent(true);
    fetch(`/api/context-manager/sessions?category=${encodeURIComponent(category)}`)
      .then((res) => res.json())
      .then((json) => {
        setRecent(json?.sessions ?? []);
        setRecentStats(json?.stats ?? { total: 0, thisWeek: 0, mostActive: null });
      })
      .catch(() => {
        setRecent([]);
        setRecentStats({ total: 0, thisWeek: 0, mostActive: null });
      })
      .finally(() => setLoadingRecent(false));
  }, [category]);

  const loadTechStack = useCallback(() => {
    fetch(`/api/context-manager/tech-stack?category=${encodeURIComponent(category)}`)
      .then((res) => res.json())
      .then((json) => setTechStack(json?.stacks ?? []))
      .catch(() => setTechStack([]));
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
    loadTechStack();
  }, [category, loadRecent, loadProjects, loadDocuments, loadTechStack]);

  function handleProposeStack() {
    setPendingPrompt(
      "Propose a recommended tech stack for this category: for each vertical/use case, which vendor would you pick based on the visibility and session data, and why? Keep it concise."
    );
  }

  function handleNewChat() {
    setView("workspace");
    setActiveSessionId(null);
    setInitialMessages([]);
    setChatKey((k) => k + 1);
  }

  async function handleOpenSession(id: string) {
    setView("workspace");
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
    setBuildAgentOpen(true);
    setAgentError(null);
    setAgentLoading(true);
    fetch(`/api/agents/custom?category=${encodeURIComponent(category)}`)
      .then((res) => res.json())
      .then((json) => {
        const agent = json?.agent;
        setAgentName(agent?.name ?? "");
        setAgentPersona(agent?.persona ?? "");
        setAgentModel(agent?.model ?? "");
      })
      .catch(() => {})
      .finally(() => setAgentLoading(false));
  }

  async function handleSaveAgent() {
    if (!agentPersona.trim()) {
      setAgentError("Describe how this agent should behave first.");
      return;
    }
    setAgentSaving(true);
    setAgentError(null);
    try {
      const res = await fetch("/api/agents/custom", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, name: agentName, persona: agentPersona, model: agentModel || null }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setAgentError(json?.error || "Failed to save");
        return;
      }
      setBuildAgentOpen(false);
      setBuildAgentMsg(`"${agentName || "Custom agent"}" is now live for this client's chat.`);
      setTimeout(() => setBuildAgentMsg(null), 5000);
    } catch (err) {
      setAgentError((err as Error).message);
    } finally {
      setAgentSaving(false);
    }
  }

  async function handleResetAgent() {
    setAgentSaving(true);
    try {
      await fetch(`/api/agents/custom?category=${encodeURIComponent(category)}`, { method: "DELETE" });
      setAgentName("");
      setAgentPersona("");
      setAgentModel("");
      setBuildAgentOpen(false);
      setBuildAgentMsg("Reverted to the default agent.");
      setTimeout(() => setBuildAgentMsg(null), 4000);
    } finally {
      setAgentSaving(false);
    }
  }

  function scrollToSection(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[240px_1fr]">
        <aside className="flex flex-col gap-5 overflow-y-auto rounded-lg border border-border bg-surface p-4">
          <div className="space-y-2">
            <div className="flex items-center gap-1 rounded-lg border border-border bg-bg p-1">
              <button
                type="button"
                onClick={() => setView("workspace")}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition ${
                  view === "workspace" ? "bg-accent-soft text-accent" : "text-muted hover:text-ink"
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                Workspace
              </button>
              <button
                type="button"
                onClick={() => setView("analytics")}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition ${
                  view === "analytics" ? "bg-accent-soft text-accent" : "text-muted hover:text-ink"
                }`}
              >
                <BarChart3 className="h-3.5 w-3.5" />
                Analytics
              </button>
            </div>
            <button
              type="button"
              onClick={handleNewChat}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-ink transition hover:bg-accent/90"
            >
              <Plus className="h-4 w-4" />
              New chat
            </button>
          </div>

          {view === "workspace" ? (
            <>
              <SidebarSection
                icon={Folder}
                title="Projects"
                action={
                  <button
                    type="button"
                    onClick={() => setAddingProject((v) => !v)}
                    className="text-muted transition hover:text-accent"
                    aria-label="New project"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                }
              >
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
          </SidebarSection>

          <SidebarSection icon={ListChecks} title="Sheets" defaultOpen={false}>
            <p className="px-2 text-xs text-muted">No sheets for {brand} yet.</p>
          </SidebarSection>

          <SidebarSection icon={FileText} title="Documents">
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
          </SidebarSection>

          <SidebarSection
            icon={Layers}
            title="Tech Stack"
            action={
              <button
                type="button"
                onClick={handleProposeStack}
                className="flex items-center gap-1 text-muted transition hover:text-accent"
                title="Ask AI to propose a stack"
              >
                <Sparkles className="h-3.5 w-3.5" />
              </button>
            }
          >
            {techStack.length === 0 ? (
              <p className="px-2 text-xs text-muted">No vertical data yet for {brand}.</p>
            ) : (
              <div className="space-y-1">
                {techStack.slice(0, 6).map((t) => (
                  <div key={t.vertical} className="rounded px-2 py-1 text-xs" title={`${t.label}: ${t.vendor}`}>
                    <div className="truncate text-muted">{t.label}</div>
                    <div className={`truncate font-medium ${t.role === "brand" ? "text-accent" : "text-ink"}`}>
                      {t.vendor} · {Math.round(t.first_pct * 100)}%
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SidebarSection>

          <SidebarSection icon={History} title="Recent" flex>
            {!loadingRecent && recentStats.total > 0 && (
              <p className="mb-2 px-2 text-[11px] text-muted">
                {recentStats.total} thread{recentStats.total === 1 ? "" : "s"} · {recentStats.thisWeek} this week
              </p>
            )}
            {loadingRecent ? (
              <SkeletonLines count={4} className="px-2" />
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
                      r.id === activeSessionId && view === "workspace"
                        ? "bg-accent-soft font-medium text-accent"
                        : "text-ink hover:bg-bg"
                    }`}
                    title={r.title}
                  >
                    <div className="truncate">{r.title}</div>
                    {r.preview && (
                      <div className="mt-0.5 truncate text-[11px] font-normal text-muted">{r.preview}</div>
                    )}
                  </button>
                ))}
              </div>
            )}
          </SidebarSection>
            </>
          ) : (
            <nav className="space-y-0.5">
              {ANALYTICS_SECTIONS.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => scrollToSection(id)}
                  className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left text-sm text-ink transition hover:bg-bg"
                >
                  <Icon className="h-3.5 w-3.5 shrink-0 text-muted" />
                  {label}
                </button>
              ))}
            </nav>
          )}
        </aside>

        {view === "analytics" ? (
          <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-border bg-surface p-4">
            <AnalyticsView category={category} />
          </div>
        ) : (
          <div className="flex min-h-0 flex-col gap-2">
            <h2 className="text-center text-3xl font-semibold tracking-tight text-ink">What do you want to know?</h2>
            <div className="min-h-0 flex-1">
              <ContextManagerChat
                key={chatKey}
                category={category}
                brand={brand}
                sessionId={activeSessionId}
                initialMessages={initialMessages}
                onSessionCreated={handleSessionCreated}
                prefillMessage={pendingPrompt}
                onPrefillConsumed={() => setPendingPrompt(null)}
                suggestionChips={EXAMPLE_PROMPTS}
                rotatingPlaceholders={EXAMPLE_PROMPTS.map((p) => p.prompt)}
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
              <ConnectToolsPanel category={category} />
              {buildAgentMsg && <span className="text-xs text-muted">{buildAgentMsg}</span>}
            </div>
          </div>
        )}
      </div>

      {buildAgentOpen && (
        <>
          <div
            className="fixed inset-0 z-40 bg-black/30"
            onClick={() => !agentSaving && setBuildAgentOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-label="Build Agent"
            className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg border border-border bg-surface p-4 shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                <Bot className="h-4 w-4" />
                Build Agent for {brand}
              </h3>
              <button
                type="button"
                onClick={() => setBuildAgentOpen(false)}
                className="rounded-md p-1 text-muted transition hover:bg-bg hover:text-ink"
                aria-label="Close"
              >
                ×
              </button>
            </div>
            {agentLoading ? (
              <SkeletonLines count={4} />
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-muted">
                  Configure a custom persona and model for this client's Context Manager chat - it applies on top
                  of the default behavior for every answer in this category.
                </p>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-ink">Agent name</label>
                  <input
                    value={agentName}
                    onChange={(e) => setAgentName(e.target.value)}
                    placeholder={`${brand} assistant`}
                    className="w-full rounded-md border border-border bg-bg px-2.5 py-1.5 text-sm text-ink placeholder-muted outline-none focus:border-accent"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-ink">Persona / instructions</label>
                  <textarea
                    value={agentPersona}
                    onChange={(e) => setAgentPersona(e.target.value)}
                    rows={5}
                    placeholder="e.g. Speak in a friendly, concise tone. Always suggest a next action. Mention our brand name instead of 'the brand'."
                    className="w-full resize-none rounded-md border border-border bg-bg px-2.5 py-1.5 text-sm text-ink placeholder-muted outline-none focus:border-accent"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-ink">Model (optional override)</label>
                  <select
                    value={agentModel}
                    onChange={(e) => setAgentModel(e.target.value)}
                    className="w-full rounded-md border border-border bg-bg px-2.5 py-1.5 text-sm text-ink outline-none focus:border-accent"
                  >
                    <option value="">Use platform default</option>
                    {AGENT_REGISTRY.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label} ({a.vendor})
                      </option>
                    ))}
                  </select>
                </div>
                {agentError && <p className="text-xs text-warning">{agentError}</p>}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleResetAgent}
                    disabled={agentSaving}
                    className="rounded-full border border-border px-3 py-1.5 text-xs text-muted transition hover:text-ink disabled:opacity-50"
                  >
                    Reset to default
                  </button>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setBuildAgentOpen(false)}
                      disabled={agentSaving}
                      className="rounded-full border border-border px-3 py-1.5 text-xs text-muted transition hover:text-ink disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveAgent}
                      disabled={agentSaving}
                      className="rounded-full bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink transition hover:bg-accent/90 disabled:opacity-50"
                    >
                      {agentSaving ? "Saving…" : "Save agent"}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

