"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { navItemsFor, type SidebarCategory } from "./Sidebar";
import type { FeatureSet } from "@/lib/clientFeatures";
import type { AuthSession } from "@/lib/auth/types";
import { isReportRoute } from "@/lib/navMenu";
import { defaultCategorySlug } from "@/lib/defaultCategory";

/** Global Cmd+K / Ctrl+K palette for quick category switch + page jump -
 *  useful once there are 10 categories x 9 nav pages to get around. */
export default function CommandPalette({
  categories,
  session,
  features,
}: {
  categories: SidebarCategory[];
  session: AuthSession | null;
  features: FeatureSet;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const category = searchParams.get("category") || defaultCategorySlug(categories);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    }
    function onOpenRequest() {
      setOpen(true);
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("open-command-palette", onOpenRequest);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("open-command-palette", onOpenRequest);
    };
  }, []);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const pageMatches = useMemo(
    () =>
      navItemsFor(session?.role === "client", features).filter(
        (item) => item.label.toLowerCase().includes(query.toLowerCase()) || item.description.toLowerCase().includes(query.toLowerCase())
      ),
    [query, features, session]
  );
  const categoryMatches = useMemo(
    () => (session?.role === "client" ? [] : categories.filter((c) => c.brand.toLowerCase().includes(query.toLowerCase()))),
    [categories, query, session]
  );

  if (!open) return null;

  function goToPage(href: string) {
    const url = `${href}?category=${encodeURIComponent(category)}`;
    if (isReportRoute(href)) window.location.assign(url);
    else router.push(url);
    setOpen(false);
  }

  function goToCategory(slug: string) {
    router.push(`${pathname}?category=${encodeURIComponent(slug)}`);
    setOpen(false);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 pt-[15vh]"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-lg rounded-lg border border-border bg-popover shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-muted" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a page or category…"
            className="w-full bg-transparent text-sm text-ink outline-none placeholder-muted"
          />
          <kbd className="shrink-0 rounded border border-border px-1.5 py-0.5 text-[10px] text-muted">Esc</kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {pageMatches.length > 0 && (
            <div className="mb-2">
              <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Pages</div>
              {pageMatches.map(({ label, href, icon: Icon, description }) => (
                <button
                  key={href}
                  type="button"
                  onClick={() => goToPage(href)}
                  className="flex w-full items-start gap-2.5 rounded-md px-2 py-2 text-left text-sm text-ink transition hover:bg-bg"
                >
                  <Icon size={15} className="mt-0.5 shrink-0 text-muted" />
                  <span>
                    {label}
                    <span className="block text-xs text-muted">{description}</span>
                  </span>
                </button>
              ))}
            </div>
          )}

          {categoryMatches.length > 0 && (
            <div>
              <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Categories</div>
              {categoryMatches.map((c) => (
                <button
                  key={c.slug}
                  type="button"
                  onClick={() => goToCategory(c.slug)}
                  className={`flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left text-sm transition hover:bg-bg ${
                    c.slug === category ? "font-medium text-accent" : "text-ink"
                  }`}
                >
                  {c.brand}
                </button>
              ))}
            </div>
          )}

          {pageMatches.length === 0 && categoryMatches.length === 0 && (
            <p className="px-2 py-4 text-center text-sm text-muted">No matches.</p>
          )}
        </div>
      </div>
    </div>
  );
}
