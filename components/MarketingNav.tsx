"use client";

import Link from "next/link";
import ThemeToggle from "@/components/ThemeToggle";

const NAV_LINKS = [
  { label: "Home", href: "/" },
  { label: "Dashboard", href: "/overview?category=cloudinary" },
  { label: "Features", href: "/features" },
];

/** Always-visible top nav (no responsive collapse), pinned to the viewport top while scrolling. */
export default function MarketingNav() {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 overflow-x-auto px-6">
        <Link href="/" className="flex shrink-0 items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-accent text-sm font-bold text-accent-ink">
            A
          </div>
          <span className="whitespace-nowrap text-[15px] font-semibold tracking-tight text-ink">
            Agent Squared
          </span>
        </Link>

        <nav className="flex shrink-0 items-center gap-1">
          {NAV_LINKS.map((l) => (
            <Link
              key={l.label}
              href={l.href}
              className="whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium text-muted transition-colors hover:bg-bg hover:text-ink"
            >
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <ThemeToggle />
          <Link
            href="/signin"
            className="whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium text-ink transition-colors hover:bg-bg"
          >
            Sign in
          </Link>
          <Link
            href="/signin"
            className="whitespace-nowrap rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-ink transition hover:bg-accent/90"
          >
            Get started
          </Link>
        </div>
      </div>
    </header>
  );
}
