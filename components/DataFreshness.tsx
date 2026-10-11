import { Clock } from "lucide-react";

function formatRelative(iso: string): string {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (days <= 0) return "today";
  if (days === 1) return "1 day ago";
  if (days < 30) return `${days} days ago`;
  const months = Math.floor(days / 30);
  return `${months} month${months === 1 ? "" : "s"} ago`;
}

/** Surfaces metrics_cache's computed_at prominently so it's never ambiguous
 *  whether what's on screen is current - flags anything older than a week. */
export default function DataFreshness({ computedAt }: { computedAt: string | null }) {
  if (!computedAt) return null;
  const days = Math.floor((Date.now() - new Date(computedAt).getTime()) / 86400000);
  const stale = days > 7;

  return (
    <div className={`flex items-center gap-1.5 text-xs ${stale ? "text-warning" : "text-muted"}`}>
      <Clock className="h-3.5 w-3.5 shrink-0" />
      <span>
        Data as of {new Date(computedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })} (
        {formatRelative(computedAt)}){stale && " · run ingest to refresh"}
      </span>
    </div>
  );
}
