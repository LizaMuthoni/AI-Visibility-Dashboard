import Link from "next/link";

export interface FilterChipItem {
  label: string;
  href: string;
  active: boolean;
}

export default function FilterChips({ items }: { items: FilterChipItem[] }) {
  return (
    <div className="mb-5 flex flex-wrap gap-1.5">
      {items.map((item) => (
        <Link
          key={item.href + item.label}
          href={item.href}
          prefetch={false}
          className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
            item.active
              ? "border-ink bg-ink text-bg"
              : "border-border bg-surface text-muted hover:text-ink"
          }`}
        >
          {item.label}
        </Link>
      ))}
    </div>
  );
}
