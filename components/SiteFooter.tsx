import Link from "next/link";
import { REQUEST_ACCESS_URL } from "@/lib/marketingSite";

/** Shared footer for the marketing pages, matching the website's footer
 *  (agentsq.co): the mark and name, Home · Sign in · Request access, and the
 *  copyright line under a rule. */
export default function SiteFooter() {
  const link = "site-mono text-[11px] text-ink/80 transition-colors hover:text-accent";
  return (
    <footer className="site-theme border-t-2 border-border bg-bg">
      <div className="mx-auto max-w-7xl px-5 py-14 sm:px-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <Link href="/" className="flex items-center gap-2.5" aria-label="AgentSq, home">
            <img src="/brand/agent2-app-dark.svg" alt="" className="h-6 w-6 shrink-0 rounded" />
            <span className="text-[15px] font-black tracking-[-0.01em] text-ink">AgentSq</span>
          </Link>
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <li>
              <Link href="/" className={link}>
                Home
              </Link>
            </li>
            <li>
              <Link href="/signin" className={link}>
                Sign in
              </Link>
            </li>
            <li>
              <a href={REQUEST_ACCESS_URL} className={link}>
                Request access
              </a>
            </li>
          </ul>
        </div>

        <div className="mt-12 border-t-2 border-ink pt-6">
          <p className="site-mono text-[10px] text-ink/60">&copy; {new Date().getFullYear()} AgentSq</p>
        </div>
      </div>
    </footer>
  );
}
