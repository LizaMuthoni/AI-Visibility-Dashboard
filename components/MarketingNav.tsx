"use client";

import { useState } from "react";
import Link from "next/link";
import ThemeToggle from "@/components/ThemeToggle";
import { FRAMEWORKS_URL, REQUEST_ACCESS_URL } from "@/lib/marketingSite";

/** Top nav in the agentsquared.co style: hard bottom rule, cyan "By Frameworks" tag,
 *  purple request-access button, and a Menu button below 1100px. Only Home, Frameworks,
 *  Sign in and Request access are linked; other pages stay reachable by URL only. */
export default function MarketingNav() {
  const [open, setOpen] = useState(false);
  const linkClass = "text-sm text-muted transition-colors hover:text-ink";

  return (
    <header className="site-theme sticky top-0 z-30 border-b-2 border-border bg-bg">
      <div className="mx-auto flex h-16 max-w-[1360px] items-center justify-between gap-4 px-6 md:px-10">
        <div className="flex shrink-0 items-center gap-2">
          <Link href="/" className="flex shrink-0 items-center gap-2" onClick={() => setOpen(false)}>
            <img src="/brand/agent2-app-dark.svg" alt="" className="h-7 w-7 shrink-0 rounded" />
            <span className="whitespace-nowrap text-[15px] font-extrabold leading-none tracking-tight text-ink">AgentSq</span>
          </Link>
          <a
            href={FRAMEWORKS_URL}
            target="_blank"
            rel="noreferrer noopener"
            className="site-mono whitespace-nowrap border border-border bg-[var(--k-site-cyan)] px-1.5 py-[3px] text-[8px] font-medium leading-tight !text-[#111] transition-colors hover:bg-[var(--k-site-purple)] hover:!text-white"
          >
            By Frameworks
          </a>
        </div>

        <nav className="hidden items-center gap-8 min-[1100px]:flex" aria-label="Main">
          <Link href="/" className={linkClass}>
            Home
          </Link>
          <a href={FRAMEWORKS_URL} target="_blank" rel="noreferrer noopener" className={linkClass}>
            Frameworks
          </a>
        </nav>

        <div className="hidden items-center gap-6 min-[1100px]:flex">
          <ThemeToggle square />
          <Link href="/signin" className={linkClass}>
            Sign in
          </Link>
          <a href={REQUEST_ACCESS_URL} className="site-btn site-btn-primary !h-9 !px-4 !text-[11px]">
            Request access
          </a>
        </div>

        <div className="flex items-center gap-3 min-[1100px]:hidden">
          <ThemeToggle square />
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-label="Menu"
            className="site-mono flex h-11 items-center gap-2.5 border-2 border-border bg-surface px-2.5 text-[11px] text-ink shadow-[4px_4px_0_var(--k-site-shadow)]"
          >
            Menu
            <span className="relative block h-2.5 w-4" aria-hidden>
              <span className={`absolute left-0 h-px w-4 bg-ink transition-transform ${open ? "top-1 rotate-45" : "top-0"}`} />
              <span className={`absolute left-0 h-px w-4 bg-ink transition-transform ${open ? "top-1 -rotate-45" : "top-2"}`} />
            </span>
          </button>
        </div>
      </div>

      {open && (
        <div className="border-t border-border px-6 pb-6 pt-2 md:px-10 min-[1100px]:hidden">
          <ul className="divide-y divide-border/70 text-[17px] text-ink">
            <li>
              <Link href="/" onClick={() => setOpen(false)} className="flex h-12 items-center">
                Home
              </Link>
            </li>
            <li>
              <a href={FRAMEWORKS_URL} target="_blank" rel="noreferrer noopener" className="flex h-12 items-center">
                Frameworks
              </a>
            </li>
            <li>
              <Link href="/signin" onClick={() => setOpen(false)} className="flex h-12 items-center">
                Sign in
              </Link>
            </li>
          </ul>
          <a href={REQUEST_ACCESS_URL} className="site-btn site-btn-primary mt-5 w-full !h-12">
            Request access
          </a>
        </div>
      )}
    </header>
  );
}
