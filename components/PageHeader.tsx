import { ReactNode } from "react";

interface PageHeaderProps {
  title: string;
  meta?: string;
  right?: ReactNode;
}

export default function PageHeader({ title, meta, right }: PageHeaderProps) {
  return (
    <div className="mb-6 flex items-start justify-between gap-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-ink">{title}</h1>
        {meta && <p className="mt-1 text-sm text-muted">{meta}</p>}
      </div>
      {right && <div className="shrink-0">{right}</div>}
    </div>
  );
}
