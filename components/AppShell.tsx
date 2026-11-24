"use client";

import { usePathname } from "next/navigation";
import Sidebar, { type SidebarCategory } from "@/components/Sidebar";
import CommandPalette from "@/components/CommandPalette";
import MarketingNav from "@/components/MarketingNav";
import SampleReportNav from "@/components/SampleReportNav";
import { SignedInProvider } from "@/components/SignedInContext";
import type { AuthSession } from "@/lib/auth/types";
import type { AgentTier } from "@/lib/agents";

/**
 * The dashboard's sidebar only applies to app routes; the marketing home
 * page renders full-width below the persistent top nav in the root layout.
 */
export default function AppShell(props: {
  categories: SidebarCategory[];
  session: AuthSession | null;
  group: AgentTier;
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
  children,
}: {
  categories: SidebarCategory[];
  session: AuthSession | null;
  group: AgentTier;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const isHome = pathname === "/" || pathname === "/signin" || pathname === "/set-password" || pathname === "/features" || pathname === "/study";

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

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden bg-bg text-ink">
      <Sidebar categories={categories} session={session} group={group} />
      <main className="min-w-0 flex-1 overflow-y-auto">{children}</main>
      <CommandPalette categories={categories} session={session} />
    </div>
  );
}
