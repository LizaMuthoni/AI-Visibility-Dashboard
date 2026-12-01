import Link from "next/link";
import { FRAMEWORKS_URL, REQUEST_ACCESS_URL } from "@/lib/marketingSite";

/** Shared footer for the marketing pages, in the website's style. */
export default function SiteFooter() {
  const label = "site-mono text-[11px] text-caption";
  const link = "text-sm text-muted transition hover:text-ink";
  return (
    <footer className="site-theme border-t-2 border-border bg-bg">
      <div className="mx-auto max-w-6xl px-6 py-12">
        <div className="grid grid-cols-1 gap-10 sm:grid-cols-3">
          <div>
            <div className="text-base font-extrabold text-label">AgentSq</div>
            <p className="mt-2 max-w-xs text-xs leading-relaxed text-muted">
              We ask coding agents the questions your buyers ask, record which vendor each picks first and every page it
              read, then show what to change.
            </p>
            <p className={`${label} mt-3`}>A Frameworks product</p>
          </div>

          <div>
            <div className={label}>This site</div>
            <ul className="mt-3 space-y-2">
              <li>
                <Link href="/" className={link}>
                  Home
                </Link>
              </li>
              <li>
                <a href={REQUEST_ACCESS_URL} className={link}>
                  Request access
                </a>
              </li>
            </ul>
          </div>

          <div>
            <div className={label}>Frameworks</div>
            <ul className="mt-3 space-y-2">
              <li>
                <a href={FRAMEWORKS_URL} target="_blank" rel="noreferrer noopener" className={link}>
                  frameworks.social
                </a>
              </li>
              <li>
                <a href={`${FRAMEWORKS_URL}Services`} target="_blank" rel="noreferrer noopener" className={link}>
                  Services
                </a>
              </li>
              <li>
                <a href={`${FRAMEWORKS_URL}Contact`} target="_blank" rel="noreferrer noopener" className={link}>
                  Contact Frameworks
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className={`${label} mt-10 flex flex-col gap-1 border-t border-border pt-6 sm:flex-row sm:items-center sm:justify-between`}>
          <span>&copy; {new Date().getFullYear()} AgentSq &middot; A Frameworks product</span>
          <span>Category studies for API, cloud and security vendors</span>
        </div>
      </div>
    </footer>
  );
}
