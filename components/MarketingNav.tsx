"use client";

import Link from "next/link";
import ThemeToggle from "@/components/ThemeToggle";
import { FRAMEWORKS_URL, REQUEST_ACCESS_URL } from "@/lib/marketingSite";

/** Always-visible top nav (no responsive collapse), pinned to the viewport top while scrolling.
 *  Only Home, Frameworks, Sign in and Request access are linked; other pages stay reachable by URL only. */
export default function MarketingNav() {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 overflow-x-auto px-6">
        <div className="flex shrink-0 items-center gap-2">
          <Link href="/" className="flex shrink-0 items-center gap-2">
            <img src="/brand/agent2-app-dark.svg" alt="" className="h-7 w-7 shrink-0 rounded" />
            <span className="whitespace-nowrap text-[15px] font-semibold tracking-tight text-ink">AgentSq</span>
          </Link>
          <a
            href={FRAMEWORKS_URL}
            target="_blank"
            rel="noreferrer noopener"
            className="whitespace-nowrap rounded-full border border-border bg-bg px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted transition hover:border-accent hover:text-accent"
          >
            By Frameworks
          </a>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Link
            href="/"
            className="whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium text-muted transition-colors hover:bg-bg hover:text-ink"
          >
            Home
          </Link>
          <a
            href={FRAMEWORKS_URL}
            target="_blank"
            rel="noreferrer noopener"
            className="whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium text-muted transition-colors hover:bg-bg hover:text-ink"
          >
            Frameworks
          </a>
          <ThemeToggle />
          <Link
            href="/signin"
            className="whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium text-ink transition-colors hover:bg-bg"
          >
            Sign in
          </Link>
          <a
            href={REQUEST_ACCESS_URL}
            className="whitespace-nowrap rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-ink transition hover:bg-accent/90"
          >
            Request access
          </a>
        </div>
      </div>
    </header>
  );
}
