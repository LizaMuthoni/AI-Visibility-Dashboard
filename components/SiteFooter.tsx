import Link from "next/link";

/** Shared footer for the marketing home page - mirrors the reference site's
 *  structure (this-site links + the Frameworks parent-company links). */
export default function SiteFooter() {
  return (
    <footer className="border-t border-border bg-surface">
      <div className="mx-auto max-w-6xl px-6 py-12">
        <div className="grid grid-cols-1 gap-10 sm:grid-cols-3">
          <div>
            <div className="text-sm font-semibold text-label">Agent Squared</div>
            <p className="mt-2 max-w-xs text-xs leading-relaxed text-muted">
              We ask coding agents the questions your buyers ask, record which vendor each picks
              first and every page it read, then show what to change.
            </p>
            <p className="mt-3 text-[11px] uppercase tracking-wide text-caption">A Frameworks product</p>
          </div>

          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-caption">This site</div>
            <ul className="mt-3 space-y-2 text-sm">
              <li>
                <Link href="/features" className="text-muted transition hover:text-ink">
                  Method
                </Link>
              </li>
              <li>
                <Link href="/overview?category=cloudinary" className="text-muted transition hover:text-ink">
                  Sample report
                </Link>
              </li>
              <li>
                <Link href="/signin" className="text-muted transition hover:text-ink">
                  Get your category study
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-caption">Frameworks</div>
            <ul className="mt-3 space-y-2 text-sm">
              <li>
                <a
                  href="https://frameworks.social/"
                  target="_blank"
                  rel="noreferrer noopener"
                  className="text-muted transition hover:text-ink"
                >
                  frameworks.social
                </a>
              </li>
              <li>
                <a
                  href="https://frameworks.social/Services"
                  target="_blank"
                  rel="noreferrer noopener"
                  className="text-muted transition hover:text-ink"
                >
                  Services
                </a>
              </li>
              <li>
                <a
                  href="https://frameworks.social/Contact"
                  target="_blank"
                  rel="noreferrer noopener"
                  className="text-muted transition hover:text-ink"
                >
                  Contact Frameworks
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-1 border-t border-border pt-6 text-[11px] text-caption sm:flex-row sm:items-center sm:justify-between">
          <span>© {new Date().getFullYear()} Agent Squared · A Frameworks product</span>
          <span>Category studies for API, cloud and security vendors</span>
        </div>
      </div>
    </footer>
  );
}
