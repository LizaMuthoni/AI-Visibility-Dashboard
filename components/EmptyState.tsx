import { ReactNode } from "react";

interface EmptyStateProps {
  title: string;
  message?: string;
  icon?: ReactNode;
}

export default function EmptyState({ title, message, icon }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-surface px-6 py-10 text-center">
      {icon && <div className="mb-2 text-muted">{icon}</div>}
      <div className="text-sm font-medium text-ink">{title}</div>
      {message && <div className="mt-1 max-w-sm text-xs text-muted">{message}</div>}
    </div>
  );
}
