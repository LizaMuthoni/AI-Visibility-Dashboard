"use client";

import { useEffect } from "react";
import { X } from "lucide-react";

export interface SidePanelTab {
  key: string;
  label: string;
}

interface SidePanelProps {
  open: boolean;
  onClose: () => void;
  label: string;
  tabs: SidePanelTab[];
  activeTab: string;
  onTabChange: (key: string) => void;
  children: React.ReactNode;
  /** "md" (default, ~28rem) for compact detail views, "wide" to nearly fill
   *  the viewport - used by the Fix list, whose tabs (sources/prompt/draft)
   *  need much more room. */
  width?: "md" | "wide";
}

/** Wide side panel that slides in from the right with its own tabs - used
 *  for "more detail" views (e.g. a fix on the Fix List). Esc, the ×, or the
 *  scrim closes it. Matches the GEO Radar design system's GR.xpanel. */
export default function SidePanel({ open, onClose, label, tabs, activeTab, onTabChange, children, width = "md" }: SidePanelProps) {
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && open) onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/30" onClick={onClose} aria-hidden="true" />
      <aside
        role="dialog"
        aria-label={label}
        className={`fixed right-0 top-0 z-50 flex h-full w-full flex-col border-l border-border bg-surface shadow-2xl ${
          width === "wide" ? "max-w-[95vw] lg:max-w-6xl" : "max-w-md"
        }`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2.5">
          <div className="flex flex-wrap gap-1">
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => onTabChange(t.key)}
                aria-selected={t.key === activeTab}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                  t.key === activeTab ? "bg-accent-soft text-accent" : "text-muted hover:text-ink"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="shrink-0 rounded-md p-1.5 text-muted transition hover:bg-bg hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
      </aside>
    </>
  );
}
