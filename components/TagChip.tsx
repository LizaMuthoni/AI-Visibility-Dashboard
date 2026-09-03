const TAG_STYLES: Record<string, string> = {
  yours: "bg-accent text-white border-accent",
  rival: "bg-ink text-white border-ink",
  "publish-here": "bg-positive/15 text-positive border-positive/30",
  "your-listing": "bg-[#2563eb]/10 text-[#2563eb] border-[#2563eb]/25",
  "request-mention": "bg-warning/20 text-[#7a5b06] border-warning/40",
  standard: "bg-bg text-muted border-border",
  news: "bg-bg text-muted border-border",
  diy: "bg-bg text-muted border-border",
  unclassified: "bg-transparent text-muted border-border",
};

export const TAG_LABELS: Record<string, string> = {
  yours: "Yours",
  rival: "Rival",
  "publish-here": "Publish here",
  "your-listing": "Your listing",
  "request-mention": "Request mention",
  standard: "Standard",
  news: "News",
  diy: "DIY",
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
