const TAG_STYLES: Record<string, string> = {
  yours: "bg-accent text-accent-ink border-accent",
  rival: "bg-ink text-bg border-ink",
  "publish-here": "bg-positive/15 text-positive border-positive/30",
  "your-listing": "bg-accent/10 text-accent border-accent/25",
  "request-mention": "bg-warning/20 text-warning-ink border-warning/40",
  standard: "bg-bg text-muted border-border",
  news: "bg-bg text-muted border-border",
  diy: "bg-bg text-muted border-border",
  "code-host": "bg-info-soft text-info-ink border-border",
  "package-registry": "bg-info-soft text-info-ink border-border",
  docs: "bg-info-soft text-info-ink border-border",
  community: "bg-info-soft text-info-ink border-border",
  "open-source": "bg-info-soft text-info-ink border-border",
  comparison: "bg-neutral-soft text-muted border-border",
  blog: "bg-neutral-soft text-muted border-border",
  video: "bg-neutral-soft text-muted border-border",
  vendor: "bg-neutral-soft text-muted border-border",
  unclassified: "bg-transparent text-muted border-border",
};

/** Display order on the Sources page: your/rival first, then developer sources, then the rest. */
export const TAG_ORDER = [
  "yours",
  "rival",
  "your-listing",
  "publish-here",
  "request-mention",
  "diy",
  "code-host",
  "package-registry",
  "docs",
  "community",
  "open-source",
  "comparison",
  "blog",
  "video",
  "news",
  "standard",
  "vendor",
  "unclassified",
];

export function compareTags(a: string, b: string): number {
  const ia = TAG_ORDER.indexOf(a);
  const ib = TAG_ORDER.indexOf(b);
  return (ia === -1 ? TAG_ORDER.length : ia) - (ib === -1 ? TAG_ORDER.length : ib) || a.localeCompare(b);
}

export const TAG_LABELS: Record<string, string> = {
  yours: "Yours",
  rival: "Rival",
  "publish-here": "Publish here",
  "your-listing": "Your listing",
  "request-mention": "Request mention",
  standard: "Standard",
  news: "News",
  diy: "DIY",
  "code-host": "Code hosts",
  "package-registry": "Package registries",
  docs: "Docs & references",
  community: "Q&A & community",
  "open-source": "Open-source projects",
  comparison: "Comparison & reviews",
  blog: "Blogs & newsletters",
  video: "Video",
  vendor: "Vendor & product sites",
  unclassified: "Unclassified",
};

interface TagChipProps {
  tag: string;
  label?: string | null;
  className?: string;
}

export default function TagChip({ tag, label, className = "" }: TagChipProps) {
  const style = TAG_STYLES[tag] ?? "bg-transparent text-muted border-border";
  const text = label || TAG_LABELS[tag] || tag;
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4 ${style} ${className}`}
    >
      {text}
    </span>
  );
}
