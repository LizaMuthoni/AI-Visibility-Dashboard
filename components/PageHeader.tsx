import { ReactNode } from "react";

interface PageHeaderProps {
  title: string;
  meta?: string;
  right?: ReactNode;
  /** Smaller title/meta text - used on pages (Overview, Context Manager)
   *  where the RAG hero below should be the prominent, centered element. */
  compact?: boolean;
}

export default function PageHeader({ title, meta, right, compact }: PageHeaderProps) {
  return (
    <div className="mb-6 flex items-start justify-between gap-4">
      <div>
        <h1
          className={
            compact ? "text-sm font-medium tracking-tight text-muted" : "text-xl font-semibold tracking-tight text-ink"
          }
        >
          {title}
        </h1>
        {meta && <p className={compact ? "mt-0.5 text-xs text-muted" : "mt-1 text-sm text-muted"}>{meta}</p>}
      </div>
      {right && <div className="shrink-0">{right}</div>}
    </div>
  );
}
