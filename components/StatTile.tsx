interface StatTileProps {
  label: string;
  value: string;
  caption?: string;
  accent?: boolean;
}

export default function StatTile({ label, value, caption, accent }: StatTileProps) {
  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-muted">{label}</div>
      <div
        className={`mt-2 text-3xl font-semibold tracking-tight ${
          accent ? "text-accent" : "text-ink"
        }`}
      >
        {value}
      </div>
      {caption && <div className="mt-2 text-xs leading-snug text-muted">{caption}</div>}
    </div>
  );
}
