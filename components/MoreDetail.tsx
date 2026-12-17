import { ChevronDown } from "lucide-react";

/** SC-05: summary first, the detail one click away ("Fix this", "See why").
 *  A plain <details>, so it works in server components and without JS. */
export default function MoreDetail({
  label,
  openLabel = "Hide",
  className = "",
  defaultOpen = false,
  children,
}: {
  label: string;
  openLabel?: string;
  className?: string;
  /** Starts open, e.g. when the reader arrived to use what is inside. */
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details className={`group ${className}`} open={defaultOpen}>
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-md border border-border px-2 py-1 text-xs font-medium text-accent hover:bg-bg [&::-webkit-details-marker]:hidden">
        <span className="group-open:hidden">{label}</span>
        <span className="hidden group-open:inline">{openLabel}</span>
        <ChevronDown size={12} className="transition-transform group-open:rotate-180" />
      </summary>
      <div className="mt-2">{children}</div>
    </details>
  );
}
