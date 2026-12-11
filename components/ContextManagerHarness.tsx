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
  X,
  Pencil,
  Trash2,
  SlidersHorizontal,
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
  { label: "Losing questions", prompt: "Which developer prompts are being run, and which one is the brand losing?" },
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

interface AgentItem {
  id: string;
  name: string;
  persona: string;
  model: string | null;
  created_at: string;
  updated_at: string;
}

interface SheetItem {
  id: number;
  title: string;
  url: string;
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

/** Workspace overlay section (Projects/Agents/Sheets/Documents/Tech Stack/
 *  Recent) - each renders as its own card in a responsive grid, collapsible
 *  so a client can tuck away ones they don't use. */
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
    <div className={`rounded-lg border border-border bg-surface p-4 ${flex ? "flex min-h-0 flex-1 flex-col" : ""}`}>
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

export default function ContextManagerHarness({
  category,
  brand,
  allowedAgentIds = [],
  initialPrompt,
}: {
  category: string;
  brand: string;
  allowedAgentIds?: string[];
  /** A question to send as soon as the chat opens (from a ?ask= link). */
  initialPrompt?: string;
}) {
  const [overlayOpen, setOverlayOpen] = useState<"workspace" | "analytics" | null>(null);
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
  const [projectMenu, setProjectMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [renamingProjectId, setRenamingProjectId] = useState<string | null>(null);
  const [renameProjectValue, setRenameProjectValue] = useState("");
  const [buildAgentOpen, setBuildAgentOpen] = useState(false);
  const [buildAgentMsg, setBuildAgentMsg] = useState<string | null>(null);
  const [agents, setAgents] = useState<AgentItem[]>([]);
  const [editingAgentId, setEditingAgentId] = useState<string | null>(null);
  const [agentName, setAgentName] = useState("");
  const [agentPersona, setAgentPersona] = useState("");
  const [agentModel, setAgentModel] = useState("");
  const [agentLoading, setAgentLoading] = useState(false);
  const [agentSaving, setAgentSaving] = useState(false);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(initialPrompt?.trim() || null);
  const [sheets, setSheets] = useState<SheetItem[]>([]);
  // Mutually exclusive "what is this chat scoped to" - a custom agent
  // persona, or a project. Shown as a dismissible pill above the chatbox;
  // the Recent list also re-scopes to whichever one is active.
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [prefTone, setPrefTone] = useState("");
  const [prefCompetitors, setPrefCompetitors] = useState("");
  const [prefNotes, setPrefNotes] = useState("");
  const [prefConstraints, setPrefConstraints] = useState("");
  const [prefApprovalMode, setPrefApprovalMode] = useState<"customer" | "agentsq_team">("customer");
  const [prefSaving, setPrefSaving] = useState(false);
  const [prefMsg, setPrefMsg] = useState<string | null>(null);

  const activeAgent = agents.find((a) => a.id === activeAgentId) ?? null;
  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;

  const loadRecent = useCallback(() => {
    setLoadingRecent(true);
    const params = new URLSearchParams({ category });
    if (activeAgentId) params.set("agentId", activeAgentId);
    if (activeProjectId) params.set("projectId", activeProjectId);
    fetch(`/api/context-manager/sessions?${params.toString()}`)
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
  }, [category, activeAgentId, activeProjectId]);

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

  const loadAgents = useCallback(() => {
    fetch(`/api/agents/custom?category=${encodeURIComponent(category)}`)
      .then((res) => res.json())
      .then((json) => setAgents(json?.agents ?? []))
      .catch(() => setAgents([]));
  }, [category]);

  const loadSheets = useCallback(() => {
    fetch(`/api/context-manager/sheets?category=${encodeURIComponent(category)}`)
      .then((res) => res.json())
      .then((json) => setSheets(json?.sheets ?? []))
      .catch(() => setSheets([]));
  }, [category]);

  useEffect(() => {
    setActiveSessionId(null);
    setInitialMessages([]);
    setChatKey((k) => k + 1);
    setActiveAgentId(null);
    setActiveProjectId(null);
    loadProjects();
    loadDocuments();
    loadTechStack();
    loadAgents();
    loadSheets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, loadProjects, loadDocuments, loadTechStack, loadAgents, loadSheets]);

  // Re-scope the Recent list whenever the active agent/project changes
  // (loadRecent itself depends on both, so this re-runs it on toggle), and
  // also whenever activeSessionId changes - the exact moment a brand-new
  // chat gets its first server-assigned id, so it shows up immediately
  // instead of only on the next unrelated re-render.
  useEffect(() => {
    loadRecent();
  }, [loadRecent, activeSessionId]);

  function handleProposeStack() {
    setPendingPrompt(
      "Propose a tech stack to install for this category: for each vertical/use case, which vendor would you install based on the visibility and session data, and why? Keep it concise."
    );
  }

  function handleNewChat() {
    setOverlayOpen(null);
    setActiveSessionId(null);
    setInitialMessages([]);
    setChatKey((k) => k + 1);
  }

  function handleClearScope() {
    setActiveAgentId(null);
    setActiveProjectId(null);
    handleNewChat();
  }

  function handleActivateAgent(agentId: string) {
    setActiveProjectId(null);
    setActiveAgentId(agentId);
    handleNewChat();
  }

  function handleActivateProject(projectId: string) {
    setActiveAgentId(null);
    setActiveProjectId(projectId);
    handleNewChat();
  }

  async function handleOpenSession(id: string) {
    setOverlayOpen(null);
    if (id === activeSessionId) return;
    const res = await fetch(`/api/context-manager/sessions/${id}`);
    const json = await res.json();
    setInitialMessages(json?.messages ?? []);
    setActiveSessionId(id);
    setActiveAgentId(json?.agentId ?? null);
    setActiveProjectId(json?.projectId ?? null);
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

  function handleProjectContextMenu(e: React.MouseEvent, p: ProjectItem) {
    e.preventDefault();
    setProjectMenu({ id: p.id, x: e.clientX, y: e.clientY });
  }

  function handleStartRenameProject(p: ProjectItem) {
    setRenamingProjectId(p.id);
    setRenameProjectValue(p.name);
    setProjectMenu(null);
  }

  async function handleSaveRenameProject() {
    const id = renamingProjectId;
    const name = renameProjectValue.trim();
    setRenamingProjectId(null);
    if (!id || !name) return;
    const res = await fetch(`/api/context-manager/projects/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (res.ok) loadProjects();
  }

  async function handleDeleteProject(id: string) {
    setProjectMenu(null);
    if (!window.confirm("Delete this project? Its past chats will stay in Recent, just unfiled.")) return;
    const res = await fetch(`/api/context-manager/projects/${id}`, { method: "DELETE" });
    if (res.ok) {
      loadProjects();
      if (activeProjectId === id) handleClearScope();
    }
  }

  function handleBuildAgent() {
    setEditingAgentId(null);
    setAgentName("");
    setAgentPersona("");
    setAgentModel("");
    setAgentError(null);
    setAgentLoading(false);
    setBuildAgentOpen(true);
  }

  function handleEditAgent(agent: AgentItem) {
    setEditingAgentId(agent.id);
    setAgentName(agent.name);
    setAgentPersona(agent.persona);
    setAgentModel(agent.model ?? "");
    setAgentError(null);
    setBuildAgentOpen(true);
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
        method: editingAgentId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          id: editingAgentId ?? undefined,
          name: agentName || "Custom agent",
          persona: agentPersona,
          model: agentModel || null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setAgentError(json?.error || "Failed to save");
        return;
      }
      setBuildAgentOpen(false);
      loadAgents();
      const savedName = agentName || "Custom agent";
      if (!editingAgentId && json.agent?.id) {
        // Brand-new agent - jump straight into chatting with it instead of
        // leaving it to "disappear" back into a list the client has to
        // remember to go find.
        handleActivateAgent(json.agent.id);
      }
      setBuildAgentMsg(`"${savedName}" is ready${!editingAgentId ? " - start chatting below." : "."}`);
      setTimeout(() => setBuildAgentMsg(null), 5000);
    } catch (err) {
      setAgentError((err as Error).message);
    } finally {
      setAgentSaving(false);
    }
  }

  async function handleDeleteAgent(agentId: string) {
    await fetch(`/api/agents/custom?category=${encodeURIComponent(category)}&id=${encodeURIComponent(agentId)}`, {
      method: "DELETE",
    });
    if (activeAgentId === agentId) handleClearScope();
    loadAgents();
  }

  function handleOpenPreferences() {
    setPrefMsg(null);
    setPreferencesOpen(true);
    fetch(`/api/context-manager/preferences?category=${encodeURIComponent(category)}`)
      .then((res) => res.json())
      .then((json) => {
        setPrefTone(json?.preferences?.tone ?? "");
        setPrefCompetitors(json?.preferences?.priority_competitors ?? "");
        setPrefNotes(json?.preferences?.notes ?? "");
        setPrefConstraints(json?.preferences?.publishing_constraints ?? "");
        setPrefApprovalMode(json?.preferences?.approval_mode === "agentsq_team" ? "agentsq_team" : "customer");
      })
      .catch(() => {});
  }

  async function handleSavePreferences() {
    setPrefSaving(true);
    setPrefMsg(null);
    try {
      const res = await fetch("/api/context-manager/preferences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          tone: prefTone,
          priorityCompetitors: prefCompetitors,
          notes: prefNotes,
          publishingConstraints: prefConstraints,
          approvalMode: prefApprovalMode,
        }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        setPrefMsg("Saved - every answer will take this into account.");
        setTimeout(() => setPreferencesOpen(false), 1200);
      }
    } finally {
      setPrefSaving(false);
    }
  }

  function scrollToSection(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col gap-2">
        {(activeAgent || activeProject) && (
          <div className="mx-auto flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent-soft px-3 py-1 text-xs font-medium text-accent">
            {activeAgent ? (
              <>
                <Bot className="h-3 w-3" /> Chatting as {activeAgent.name}
              </>
            ) : (
              <>
                <Folder className="h-3 w-3" /> In project: {activeProject?.name}
              </>
            )}
            <button type="button" onClick={handleClearScope} aria-label="Clear" className="text-accent/70 hover:text-accent">
              <X className="h-3 w-3" />
            </button>
          </div>
        )}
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
            agentId={activeAgentId}
            projectId={activeProjectId}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleNewChat}
            className="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-medium text-ink transition hover:border-accent hover:text-accent"
          >
            <Plus className="h-3.5 w-3.5" />
            New chat
          </button>
          <button
            type="button"
            onClick={() => setOverlayOpen("workspace")}
            className="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-medium text-ink transition hover:border-accent hover:text-accent"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            Workspace
          </button>
          <button
            type="button"
            onClick={() => setOverlayOpen("analytics")}
            className="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-medium text-ink transition hover:border-accent hover:text-accent"
          >
            <BarChart3 className="h-3.5 w-3.5" />
            Analytics
          </button>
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
          <button
            type="button"
            onClick={handleOpenPreferences}
            className="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-medium text-ink transition hover:border-accent hover:text-accent"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Preferences
          </button>
          <ConnectToolsPanel category={category} />
          {buildAgentMsg && <span className="text-xs text-muted">{buildAgentMsg}</span>}
        </div>

        {addingProject && (
          <div className="flex gap-1.5">
            <input
              autoFocus
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleCreateProject()}
              placeholder="Project name"
              className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink placeholder-muted focus:border-accent focus:outline-none"
            />
            <button
              type="button"
              onClick={handleCreateProject}
              className="rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-ink hover:bg-accent/90"
            >
              Add
            </button>
          </div>
        )}
      </div>

      {overlayOpen && (
        <div className="fixed inset-0 z-50 flex flex-col bg-bg">
          <div className="flex shrink-0 items-center justify-between border-b border-border bg-surface px-6 py-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
              {overlayOpen === "workspace" ? <LayoutGrid className="h-4 w-4 text-accent" /> : <BarChart3 className="h-4 w-4 text-accent" />}
              {overlayOpen === "workspace" ? "Workspace" : "Analytics"}
            </h2>
            <button
              type="button"
              onClick={() => setOverlayOpen(null)}
              aria-label="Close"
              className="rounded-md p-1.5 text-muted transition hover:bg-bg hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-6">
            {overlayOpen === "workspace" ? (
              <div className="mx-auto grid max-w-6xl grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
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
                {projects.map((p) =>
                  renamingProjectId === p.id ? (
                    <div key={p.id} className="flex gap-1 px-2 py-0.5">
                      <input
                        autoFocus
                        value={renameProjectValue}
                        onChange={(e) => setRenameProjectValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleSaveRenameProject();
                          if (e.key === "Escape") setRenamingProjectId(null);
                        }}
                        onBlur={handleSaveRenameProject}
                        className="min-w-0 flex-1 rounded border border-accent bg-bg px-2 py-1 text-xs text-ink focus:outline-none"
                      />
                    </div>
                  ) : (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleActivateProject(p.id)}
                      onContextMenu={(e) => handleProjectContextMenu(e, p)}
                      className={`block w-full truncate rounded px-2 py-1.5 text-left text-sm transition ${
                        activeProjectId === p.id ? "bg-accent-soft font-medium text-accent" : "text-ink hover:bg-bg"
                      }`}
                      title={`${p.name} (right-click for options)`}
                    >
                      {p.name}
                    </button>
                  )
                )}
              </div>
            )}
          </SidebarSection>

          {projectMenu && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setProjectMenu(null)} onContextMenu={(e) => { e.preventDefault(); setProjectMenu(null); }} />
              <div
                className="fixed z-50 w-36 overflow-hidden rounded-md border border-border bg-popover shadow-lg"
                style={{ top: projectMenu.y, left: projectMenu.x }}
              >
                <button
                  type="button"
                  onClick={() => {
                    const p = projects.find((pr) => pr.id === projectMenu.id);
                    if (p) handleStartRenameProject(p);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-ink hover:bg-bg"
                >
                  <Pencil className="h-3 w-3" /> Rename
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteProject(projectMenu.id)}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-warning hover:bg-bg"
                >
                  <Trash2 className="h-3 w-3" /> Delete
                </button>
              </div>
            </>
          )}

          <SidebarSection
            icon={Bot}
            title="Agents"
            action={
              <button
                type="button"
                onClick={handleBuildAgent}
                className="text-muted transition hover:text-accent"
                aria-label="Build agent"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            }
          >
            {agents.length === 0 ? (
              <p className="px-2 text-xs text-muted">No agents built for {brand} yet.</p>
            ) : (
              <div className="space-y-0.5">
                {agents.map((a) => (
                  <div
                    key={a.id}
                    className={`group flex items-center gap-1 rounded px-2 py-1.5 text-sm transition ${
                      activeAgentId === a.id ? "bg-accent-soft font-medium text-accent" : "text-ink hover:bg-bg"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleActivateAgent(a.id)}
                      className="min-w-0 flex-1 truncate text-left"
                      title={a.persona}
                    >
                      {a.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleEditAgent(a)}
                      className="shrink-0 text-muted opacity-0 transition hover:text-accent group-hover:opacity-100"
                      aria-label={`Edit ${a.name}`}
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteAgent(a.id)}
                      className="shrink-0 text-muted opacity-0 transition hover:text-warning group-hover:opacity-100"
                      aria-label={`Delete ${a.name}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </SidebarSection>

          <SidebarSection icon={ListChecks} title="Sheets" defaultOpen={false}>
            {sheets.length === 0 ? (
              <p className="px-2 text-xs text-muted">No sheets for {brand} yet - export one from the chat footer.</p>
            ) : (
              <div className="space-y-0.5">
                {sheets.map((s) => (
                  <a
                    key={s.id}
                    href={s.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="block truncate rounded px-2 py-1.5 text-xs text-muted transition hover:bg-bg hover:text-accent"
                    title={s.title}
                  >
                    {s.title}
                  </a>
                ))}
              </div>
            )}
          </SidebarSection>

          <SidebarSection icon={FileText} title="Documents">
            {documents.length === 0 ? (
              <p className="px-2 text-xs text-muted">No documents yet - ask a question to pull some in.</p>
            ) : (
              <div className="space-y-0.5">
                {documents.slice(0, 8).map((d) => (
                  <a
                    key={d.domain}
                    href={d.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="block truncate rounded px-2 py-1.5 text-xs text-muted transition hover:bg-bg hover:text-accent"
                    title={d.url}
                  >
                    {d.domain}
                  </a>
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
                      r.id === activeSessionId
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
              </div>
            ) : (
              <div className="mx-auto grid max-w-6xl grid-cols-1 gap-6 lg:grid-cols-[200px_1fr]">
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
                <div className="min-w-0">
                  <AnalyticsView category={category} />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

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
            className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg border border-border bg-popover p-4 shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                <Bot className="h-4 w-4" />
                {editingAgentId ? "Edit agent" : `Build Agent for ${brand}`}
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
                  Configure a custom persona and model - once saved you can chat with it right away, and find it
                  again anytime in the Agents list with its own conversation history.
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
                    {AGENT_REGISTRY.filter((a) => allowedAgentIds.includes(a.id)).map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label} ({a.vendor})
                      </option>
                    ))}
                  </select>
                  {allowedAgentIds.length === 0 && (
                    <p className="text-[11px] text-muted">
                      No agents are granted to this account yet - leave this as the platform default.
                    </p>
                  )}
                </div>
                {agentError && <p className="text-xs text-warning">{agentError}</p>}
                <div className="flex items-center justify-between gap-2 pt-1">
                  {editingAgentId ? (
                    <button
                      type="button"
                      onClick={() => {
                        setBuildAgentOpen(false);
                        handleDeleteAgent(editingAgentId);
                      }}
                      disabled={agentSaving}
                      className="rounded-full border border-border px-3 py-1.5 text-xs text-warning transition hover:bg-warning-soft disabled:opacity-50"
                    >
                      Delete agent
                    </button>
                  ) : (
                    <span />
                  )}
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
                      {agentSaving ? "Saving…" : editingAgentId ? "Save changes" : "Build agent"}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {preferencesOpen && (
        <>
          <div
            className="fixed inset-0 z-40 bg-black/30"
            onClick={() => !prefSaving && setPreferencesOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-label="Preferences"
            className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg border border-border bg-popover p-4 shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                <SlidersHorizontal className="h-4 w-4" />
                Preferences for {brand}
              </h3>
              <button
                type="button"
                onClick={() => setPreferencesOpen(false)}
                className="rounded-md p-1 text-muted transition hover:bg-bg hover:text-ink"
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <p className="mb-3 text-xs text-muted">
              Applied to every Context Manager answer for this category, regardless of which agent (if any) is
              active - a lightweight memory layer across sessions.
            </p>
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-ink">Tone</label>
                <input
                  value={prefTone}
                  onChange={(e) => setPrefTone(e.target.value)}
                  placeholder="e.g. Confident and concise, avoid hedging"
                  className="w-full rounded-md border border-border bg-bg px-2.5 py-1.5 text-sm text-ink placeholder-muted outline-none focus:border-accent"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-ink">Competitors to prioritize</label>
                <input
                  value={prefCompetitors}
                  onChange={(e) => setPrefCompetitors(e.target.value)}
                  placeholder="e.g. Focus comparisons on Figma and Adobe Express"
                  className="w-full rounded-md border border-border bg-bg px-2.5 py-1.5 text-sm text-ink placeholder-muted outline-none focus:border-accent"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-ink">Other notes</label>
                <textarea
                  value={prefNotes}
                  onChange={(e) => setPrefNotes(e.target.value)}
                  rows={3}
                  placeholder="Anything else every answer should keep in mind"
                  className="w-full resize-none rounded-md border border-border bg-bg px-2.5 py-1.5 text-sm text-ink placeholder-muted outline-none focus:border-accent"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-ink">Publishing constraints</label>
                <textarea
                  value={prefConstraints}
                  onChange={(e) => setPrefConstraints(e.target.value)}
                  rows={3}
                  placeholder="Rules for content we draft for you, e.g. No pricing claims. Never disparage a competitor. Legal reviews comparison tables."
                  className="w-full resize-none rounded-md border border-border bg-bg px-2.5 py-1.5 text-sm text-ink placeholder-muted outline-none focus:border-accent"
                />
                <p className="text-[11px] text-muted">Applied to fix drafts as hard rules.</p>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-ink">Who approves drafts</label>
                <select
                  value={prefApprovalMode}
                  onChange={(e) => setPrefApprovalMode(e.target.value === "agentsq_team" ? "agentsq_team" : "customer")}
                  className="w-full rounded-md border border-border bg-bg px-2.5 py-1.5 text-sm text-ink outline-none focus:border-accent"
                >
                  <option value="customer">Only our own team</option>
                  <option value="agentsq_team">Our team, or the AgentSq team for us</option>
                </select>
                <p className="text-[11px] text-muted">A draft can only be pushed after someone with this permission approves it.</p>
              </div>
              {prefMsg && <p className="text-xs text-positive-ink">{prefMsg}</p>}
              <div className="flex justify-end gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setPreferencesOpen(false)}
                  disabled={prefSaving}
                  className="rounded-full border border-border px-3 py-1.5 text-xs text-muted transition hover:text-ink disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSavePreferences}
                  disabled={prefSaving}
                  className="rounded-full bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink transition hover:bg-accent/90 disabled:opacity-50"
                >
                  {prefSaving ? "Saving…" : "Save preferences"}
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

