import { considered } from "@/lib/outcomes";
import Link from "next/link";
import BrandLogo from "./BrandLogo";

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

// Explicit hex/rgba colors (not Tailwind utility classes) so the bar always
// renders regardless of how the theme's custom-color utilities compile - // see the Tailwind v4 @layer note in app/globals.css. Values come from the
// --k-chart-* theme tokens so they follow the light/dark palette.
const TRACK_COLOR = "var(--k-bg)";
const SEEN_COLOR = "var(--k-chart-seen)";
const SEEN_COLOR_BRAND = "var(--k-chart-brand-seen)";
const FIRST_COLOR = "var(--k-chart-neutral)";
const FIRST_COLOR_BRAND = "var(--k-accent)";

interface VisibilityBarProps {
  name?: string;
  domain?: string | null;
  firstPct: number;
  seenPct: number;
  sovPct?: number;
  highlight?: boolean;
  href?: string;
  rank?: number;
  compact?: boolean;
  /** Omit the name column - for reuse inside a table that already has its own name column. */
  hideName?: boolean;
  /** Omit the "N% first · N% seen" text label - for reuse where the numbers are shown elsewhere. */
  hideLabel?: boolean;
}

/**
 * A ranked row: name on the left, a double bar (lighter/wider = seen%,
 * darker/narrower = first%) in the middle, and a "52% first · 79% seen"
 * label on the right. Used on Overview, Competitors, and Sources.
 */
export default function VisibilityBar({
  name,
  domain,
  firstPct,
  seenPct,
  sovPct,
  highlight,
  href,
  rank,
  compact,
  hideName,
  hideLabel,
}: VisibilityBarProps) {
  const seenW = Math.max(seenPct * 100, seenPct > 0 ? 2 : 0);
  const firstW = Math.max(firstPct * 100, firstPct > 0 ? 2 : 0);

  const nameEl = name ? (
    <div
      className={`flex min-w-0 shrink-0 items-center gap-1.5 text-sm ${compact ? "w-24 text-xs" : "w-36"} ${
        highlight ? "font-semibold text-accent" : "text-ink"
      } ${href ? "hover:underline" : ""}`}
      title={name}
    >
      <BrandLogo name={name} domain={domain} size={compact ? 14 : 16} />
      <span className="truncate">{name}</span>
    </div>
  ) : null;

  return (
    <div
      className={`flex items-center gap-3 rounded-md px-2 ${compact ? "py-1" : "py-2"} ${
        highlight ? "bg-accent/[0.06]" : ""
      }`}
    >
      {rank !== undefined && (
        <div className="w-5 shrink-0 text-right text-xs tabular-nums text-muted">{rank}</div>
      )}
      {!hideName && (href && nameEl ? <Link href={href}>{nameEl}</Link> : nameEl)}
      <div
        className={`relative min-w-[40px] flex-1 overflow-hidden rounded-sm ${
          compact ? "h-2.5" : "h-4"
        }`}
        style={{ backgroundColor: TRACK_COLOR }}
      >
        <div
          className="absolute inset-y-0 left-0 rounded-sm"
          style={{ width: `${seenW}%`, backgroundColor: highlight ? SEEN_COLOR_BRAND : SEEN_COLOR }}
        />
        <div
          className="absolute inset-y-0 left-0 rounded-sm"
          style={{ width: `${firstW}%`, backgroundColor: highlight ? FIRST_COLOR_BRAND : FIRST_COLOR }}
        />
      </div>
      {!hideLabel && (
        <div
          className={`shrink-0 text-right tabular-nums text-muted ${
            compact ? "w-24 text-[11px]" : "w-40 text-xs"
          }`}
        >
          {pct(firstPct)} installed · {pct(considered(seenPct, firstPct))} considered
        </div>
      )}
      {sovPct !== undefined && (
        <div className="w-16 shrink-0 text-right text-xs tabular-nums text-muted">
          {pct(sovPct)} SOV
        </div>
      )}
    </div>
  );
}
