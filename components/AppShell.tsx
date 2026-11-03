"use client";

import { usePathname } from "next/navigation";
import Sidebar, { type SidebarCategory } from "@/components/Sidebar";
import CommandPalette from "@/components/CommandPalette";
import MarketingNav from "@/components/MarketingNav";
import type { AuthSession } from "@/lib/auth/types";

/**
 * The dashboard's sidebar only applies to app routes; the marketing home
 * page renders full-width below the persistent top nav in the root layout.
 */
export default function AppShell({
  categories,
  session,
  children,
}: {
  categories: SidebarCategory[];
  session: AuthSession | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const isHome = pathname === "/" || pathname === "/signin" || pathname === "/features" || pathname === "/study";

  if (isHome) {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <MarketingNav />
        {children}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden bg-bg text-ink">
      <Sidebar categories={categories} session={session} />
      <main className="min-w-0 flex-1 overflow-y-auto">{children}</main>
      <CommandPalette categories={categories} session={session} />
    </div>
  );
}
