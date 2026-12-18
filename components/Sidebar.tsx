"use client";

import Link from "next/link";
import ReportNavLink from "./ReportNavLink";
import { usePathname, useSearchParams, useRouter } from "next/navigation";
import { useState, useTransition, useRef, useEffect } from "react";
import {
  LayoutDashboard,
  Bot,
  Cpu,
  MessageSquareText,
  Swords,
  Link2,
  FileText,
  Wrench,
  History,
  FlaskConical,
  ChevronDown,
  RefreshCw,
  Sparkles,
  Search,
  LogOut,
  UserCog,
  Users2,
  Activity,
  ExternalLink,
  Plug,
  GitBranch,
  LifeBuoy,
  CircleCheckBig,
  Compass,
} from "lucide-react";
import type { AuthSession } from "@/lib/auth/types";
import { defaultCategorySlug } from "@/lib/defaultCategory";
import type { AgentTier } from "@/lib/agents";
import { SESSION_COST_USD, formatUsd } from "@/lib/costEstimates";
import { GROUP_COOKIE, GROUP_LABELS, availableGroups } from "@/lib/agentGroup";
import type { FeatureSet } from "@/lib/clientFeatures";
import { isMenuItemActive, menuFor } from "@/lib/navMenu";

const NAV_ICONS: Record<string, typeof Compass> = {
  "/get-started": Compass,
  "/overview": LayoutDashboard,
  "/context-manager": Sparkles,
  "/coding-agents": Bot,
  "/models": Cpu,
  "/agentsq-sandbox": ExternalLink,
  "/agentsq-plugin": Plug,
  "/prompts": MessageSquareText,
  "/competitors": Swords,
  "/sources": Link2,
  "/pages": FileText,
  "/fixes": Wrench,
  "/approvals": CircleCheckBig,
  "/sessions": History,
  "/experiments": FlaskConical,
};

/** The menu this viewer sees (JA-05, lib/navMenu.ts): Josh's shorter menu for
 *  a client, everything for staff, with ADM-05's feature switches applied. */
export function navItemsFor(isClient: boolean, features: FeatureSet) {
  return menuFor(isClient, features).map((item) => ({ ...item, label: item.shownLabel, icon: NAV_ICONS[item.href] ?? Compass }));
}

export interface SidebarCategory {
  slug: string;
  brand: string;
}

export default function Sidebar({
  categories,
  session,
  group: initialGroup,
  features,
  onNavigate,
}: {
  categories: SidebarCategory[];
  session: AuthSession | null;
  group: AgentTier;
  features: FeatureSet;
  onNavigate?: () => void;
}) {
  const [group, setGroup] = useState<AgentTier>(initialGroup);
  const groups = availableGroups(session, features.ai_models);
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [refreshMsg, setRefreshMsg] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isClient = session?.role === "client";
  const isAdmin = session?.role === "admin";
  const [waitingRequests, setWaitingRequests] = useState(0);

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  // Access requests still waiting for the team (ADM-04), re-read on each page change.
  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    fetch("/api/admin/access-requests?summary=1")
      .then((res) => res.json())
      .then((json) => {
        if (!cancelled && json?.ok) setWaitingRequests(json.waiting ?? 0);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isAdmin, pathname]);

  async function handleSignOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/signin";
  }

  const category = searchParams.get("category") || defaultCategorySlug(categories);
  const currentCat = categories.find((c) => c.slug === category);

  function withCategory(href: string) {
    return `${href}?category=${encodeURIComponent(category)}`;
  }

  function pollForNewData(beforeComputedAt: string | null) {
    if (pollRef.current) clearInterval(pollRef.current);
    const startedAt = Date.now();
    pollRef.current = setInterval(async () => {
      // Give up after 10 minutes - GitHub Actions can be slow/queued behind
      // other jobs, and we don't want to poll forever.
      if (Date.now() - startedAt > 10 * 60 * 1000) {
        if (pollRef.current) clearInterval(pollRef.current);
        return;
      }
      try {
        const res = await fetch(`/api/refresh?category=${encodeURIComponent(category)}`);
        const json = await res.json().catch(() => ({}));
        if (json?.ok && json.computedAt && json.computedAt !== beforeComputedAt) {
          if (pollRef.current) clearInterval(pollRef.current);
          setRefreshMsg("New data is ready");
          router.refresh();
        }
      } catch {
        // Transient network error - just try again on the next tick.
      }
    }, 15000);
  }

  function handleRefresh() {
    setRefreshMsg(null);
    startRefresh(async () => {
      let beforeComputedAt: string | null = null;
      try {
        const before = await fetch(`/api/refresh?category=${encodeURIComponent(category)}`).then((r) => r.json());
        beforeComputedAt = before?.computedAt ?? null;
      } catch {
        // Non-fatal - polling just won't have a baseline to compare against.
      }
      try {
        const res = await fetch("/api/refresh", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ category }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || json?.ok === false) {
          setRefreshMsg(json?.error || "Refresh failed");
        } else if (json?.queued) {
          setRefreshMsg(json.alreadyRunning ? `${json.message} Checking every 15s…` : "Refresh queued - checking for new data every 15s…");
          pollForNewData(beforeComputedAt);
        } else {
          setRefreshMsg(`Refreshed · ${json.n_sessions ?? "?"} sessions`);
          router.refresh();
        }
      } catch (err) {
        setRefreshMsg((err as Error).message);
      }
    });
  }

  function selectGroup(next: AgentTier) {
    if (next === group) return;
    document.cookie = `${GROUP_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    setGroup(next);
    router.refresh();
  }

  return (
    <aside className="flex h-full w-60 shrink-0 flex-col overflow-y-auto border-r border-border bg-surface">
      <div className="flex items-center gap-2 border-b border-border px-5 py-5">
        <img src="/brand/agent2-app-dark.svg" alt="" className="h-6 w-6 shrink-0 rounded" />
        <span className="text-[15px] font-semibold tracking-tight text-ink">AgentSq</span>
      </div>

      <div className="relative mx-3 mt-4">
        {isClient ? (
          <div className="flex w-full items-center rounded-md border border-border bg-bg px-3 py-2 text-left text-sm text-ink">
            <span className="truncate font-medium">{currentCat?.brand ?? category}</span>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setPickerOpen((v) => !v)}
              className="flex w-full items-center justify-between rounded-md border border-border bg-bg px-3 py-2 text-left text-sm text-ink"
            >
              <span className="truncate font-medium">{currentCat?.brand ?? "Select a category"}</span>
              <ChevronDown size={16} className="shrink-0 text-muted" />
            </button>
            {pickerOpen && (
              <div className="absolute left-0 right-0 top-full z-10 mt-1 rounded-md border border-border bg-popover py-1 shadow-md">
                {categories.map((c) => (
                  <Link
                    key={c.slug}
                    href={`${pathname}?category=${encodeURIComponent(c.slug)}`}
                    replace
                    onNavigate={onNavigate}
                    onClick={() => setPickerOpen(false)}
                    className={`block px-3 py-1.5 text-sm hover:bg-bg ${
                      c.slug === category ? "font-semibold text-accent" : "text-ink"
                    }`}
                  >
                    {c.brand}
                  </Link>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <button
        type="button"
        onClick={() => window.dispatchEvent(new Event("open-command-palette"))}
        className="mx-3 mt-2 flex items-center justify-between rounded-md border border-border bg-bg px-3 py-1.5 text-xs text-muted transition hover:border-accent hover:text-accent"
      >
        <span className="flex items-center gap-1.5">
          <Search size={13} />
          Search
        </span>
        <kbd className="rounded border border-border px-1 py-0.5 text-[10px]">⌘K</kbd>
      </button>

      {groups.length > 1 && (
        <div className="mx-3 mt-2">
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">Viewing data from</div>
          <div className="flex rounded-md border border-border bg-bg p-0.5">
            {groups.map((g) => (
              <button
                key={g}
                type="button"
                disabled={groups.length === 1}
                onClick={() => selectGroup(g)}
                className={`flex-1 rounded px-2 py-1 text-xs font-medium transition ${
                  g === group ? "bg-accent-soft text-accent" : "text-muted hover:text-ink"
                }`}
              >
                {GROUP_LABELS[g]}
              </button>
            ))}
          </div>
        </div>
      )}

      <nav className="mt-4 flex-1 space-y-0.5 px-3">
        {navItemsFor(isClient, features).map((item) => {
          const { label, href, icon: Icon, description } = item;
          return (
            <ReportNavLink
              key={label}
              href={withCategory(href)}
              onNavigate={onNavigate}
              title={description}
              className={`flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors ${
                isMenuItemActive(item, pathname, isClient)
                  ? "bg-accent/10 font-medium text-accent"
                  : "text-muted hover:bg-bg hover:text-ink"
              }`}
            >
              <Icon size={16} className="shrink-0" />
              <span>{label}</span>
            </ReportNavLink>
          );
        })}
      </nav>

      <div className="border-t border-border px-3 py-4">
        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          title={`Re-runs the study. Each coding-agent session costs about ${formatUsd(SESSION_COST_USD["coding-agent"])} and each AI-model session about ${formatUsd(SESSION_COST_USD.model)}.`}
          className="flex w-full items-center justify-center gap-2 rounded-md border border-border bg-bg px-3 py-2 text-xs font-medium text-ink transition-colors hover:bg-border/40 disabled:opacity-60"
        >
          <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} />
          {refreshing ? "Refreshing…" : "Refresh data"}
        </button>
        {refreshMsg && <div className="mt-2 text-[11px] leading-snug text-muted">{refreshMsg}</div>}

        {(session?.role === "admin" || session?.role === "team") && (
          <Link
            href="/activation"
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-md border border-border bg-bg px-3 py-2 text-xs font-medium text-ink transition-colors hover:bg-border/40"
          >
            <LifeBuoy size={13} />
            Activation queue
          </Link>
        )}

        {session?.role === "admin" && (
          <div className="mt-2 space-y-1.5">
            <div className="px-1 text-[10px] font-semibold uppercase tracking-wide text-muted">Admin</div>
            <Link
              href="/admin/overview"
              className="flex w-full items-center justify-center gap-2 rounded-md border border-border bg-bg px-3 py-2 text-xs font-medium text-ink transition-colors hover:bg-border/40"
            >
              <Activity size={13} />
              All clients
            </Link>
            <Link
              href="/admin/clients"
              className="flex w-full items-center justify-center gap-2 rounded-md border border-border bg-bg px-3 py-2 text-xs font-medium text-ink transition-colors hover:bg-border/40"
            >
              <UserCog size={13} />
              Clients
              {waitingRequests > 0 && (
                <span
                  className="rounded-full bg-accent px-1.5 text-[10px] font-semibold leading-4 text-accent-ink tabular-nums"
                  title={`${waitingRequests} access request${waitingRequests === 1 ? "" : "s"} waiting`}
                >
                  {waitingRequests}
                </span>
              )}
            </Link>
            <Link
              href="/admin/team"
              className="flex w-full items-center justify-center gap-2 rounded-md border border-border bg-bg px-3 py-2 text-xs font-medium text-ink transition-colors hover:bg-border/40"
            >
              <Users2 size={13} />
              Management
            </Link>
            <Link
              href="/admin/monitoring"
              className="flex w-full items-center justify-center gap-2 rounded-md border border-border bg-bg px-3 py-2 text-xs font-medium text-ink transition-colors hover:bg-border/40"
            >
              <Activity size={13} />
              Monitoring
            </Link>
            <Link
              href="/admin/github"
              className="flex w-full items-center justify-center gap-2 rounded-md border border-border bg-bg px-3 py-2 text-xs font-medium text-ink transition-colors hover:bg-border/40"
            >
              <GitBranch size={13} />
              GitHub Issues
            </Link>
          </div>
        )}

        {session && (
          <button
            type="button"
            onClick={handleSignOut}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-md px-3 py-2 text-xs font-medium text-muted transition-colors hover:bg-border/40 hover:text-ink"
          >
            <LogOut size={13} />
            Sign out
          </button>
        )}
      </div>
    </aside>
  );
}
