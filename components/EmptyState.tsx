import { ReactNode } from "react";
import Link from "next/link";
import { Sparkles } from "lucide-react";

/** What a page says before a client's first study has produced results (IMP-07). */
export const NO_STUDY_YET_MESSAGE =
  "The first study for this client hasn't produced results yet. This page fills in on its own once it has.";
export const NO_STUDY_ACTION = { label: "See what happens next", href: "/get-started" };

interface EmptyStateProps {
  title: string;
  message?: string;
  icon?: ReactNode;
  /** What to do next. An empty page should always say how to fill it. */
  action?: { label: string; href: string };
}

/** Shown wherever a category has no data yet for some view - reused across
 *  ~15 pages, so one warmer default (a soft accent badge instead of plain
 *  gray text) lifts the whole app's "nothing here yet" moments at once. */
export default function EmptyState({ title, message, icon, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-surface px-6 py-12 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-accent-soft text-accent">
        {icon ?? <Sparkles className="h-5 w-5" />}
      </div>
      <div className="text-sm font-semibold text-ink">{title}</div>
      {message && <div className="mt-1.5 max-w-sm text-xs leading-relaxed text-muted">{message}</div>}
      {action && (
        <Link
          href={action.href}
          className="mt-4 rounded-md border border-border bg-bg px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-border/40"
        >
          {action.label}
        </Link>
      )}
    </div>
  );
}
