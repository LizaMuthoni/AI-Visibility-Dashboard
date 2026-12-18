"use client";

import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Menu } from "lucide-react";
import Sidebar, { type SidebarCategory } from "@/components/Sidebar";
import CommandPalette from "@/components/CommandPalette";
import MarketingNav from "@/components/MarketingNav";
import SampleReportNav from "@/components/SampleReportNav";
import { SignedInProvider } from "@/components/SignedInContext";
import UsageTracker from "@/components/UsageTracker";
import type { AuthSession } from "@/lib/auth/types";
import type { AgentTier } from "@/lib/agents";
import type { FeatureSet } from "@/lib/clientFeatures";

/**
 * The dashboard's sidebar only applies to app routes; the marketing home
 * page renders full-width below the persistent top nav in the root layout.
 */
export default function AppShell(props: {
  categories: SidebarCategory[];
  session: AuthSession | null;
  group: AgentTier;
  features: FeatureSet;
  children: React.ReactNode;
}) {
  return (
    <SignedInProvider signedIn={!!props.session}>
      <AppShellInner {...props} />
    </SignedInProvider>
  );
}

function AppShellInner({
  categories,
  session,
  group,
  features,
  children,
}: {
  categories: SidebarCategory[];
  session: AuthSession | null;
  group: AgentTier;
  features: FeatureSet;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [navOpen, setNavOpen] = useState(false);

  // A tap before hydration has no handler. Enable the menu when it can
  // respond and close it on subsequent route or category changes.
  const [menuReady, setMenuReady] = useState(false);
  useEffect(() => {
    setNavOpen(false);
    setMenuReady(true);
  }, [pathname, searchParams]);

  useEffect(() => {
    if (!navOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setNavOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navOpen]);

  const isHome = pathname === "/" || pathname === "/signin" || pathname === "/set-password" || pathname === "/request-access" || pathname === "/features" || pathname === "/study";

  if (isHome) {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <MarketingNav />
        {children}
      </div>
    );
  }

  // Signed-out visitors can only be here for the public sample report, which
  // must not expose the app sidebar (or the list of other brands).
  if (!session) {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <MarketingNav />
        <SampleReportNav />
        {children}
      </div>
    );
  }

  // Below md the sidebar would leave the page a sliver of the screen, so it
  // becomes a slide-over opened from a slim top bar.
  return (
    <div className="flex min-h-0 flex-1 overflow-hidden bg-bg text-ink">
      <div
        id="app-nav"
        className={`fixed inset-y-0 left-0 z-40 flex transition-transform md:static md:visible md:translate-x-0 md:transition-none ${
          navOpen ? "visible translate-x-0 shadow-xl" : "invisible -translate-x-full"
        }`}
      >
        <Sidebar
          categories={categories}
          session={session}
          group={group}
          features={features}
          onNavigate={() => setNavOpen(false)}
        />
      </div>
      {navOpen && <button type="button" aria-label="Close menu" onClick={() => setNavOpen(false)} className="fixed inset-0 z-30 bg-black/40 md:hidden" />}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-border bg-surface px-4 py-3 md:hidden">
          <button
            type="button"
            onClick={() => setNavOpen(true)}
            aria-label="Open menu"
            disabled={!menuReady}
            aria-expanded={navOpen}
            aria-controls="app-nav"
            className="-ml-1 rounded-md p-1.5 text-ink hover:bg-bg"
          >
            <Menu size={20} />
          </button>
          <img src="/brand/agent2-app-dark.svg" alt="" className="h-6 w-6 shrink-0 rounded" />
          <span className="text-[15px] font-semibold tracking-tight text-ink">AgentSq</span>
        </header>
        <main className="min-w-0 flex-1 overflow-y-auto">{children}</main>
      </div>
      <CommandPalette categories={categories} session={session} features={features} />
      <UsageTracker />
    </div>
  );
}
