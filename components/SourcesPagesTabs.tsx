import Link from "next/link";

const TABS = [
  { href: "/sources", label: "Sources", text: "the sites agents read" },
  { href: "/pages", label: "Pages", text: "the pages agents read most" },
] as const;

/** Sources and Pages are one item in the client menu (JA-05): this switches between them. */
export default function SourcesPagesTabs({ current, category }: { current: "/sources" | "/pages"; category: string }) {
  return (
    <div className="mb-4 flex gap-1.5">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={`${t.href}?category=${category}`}
          title={t.text}
          aria-current={t.href === current ? "page" : undefined}
          className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
            t.href === current ? "border-accent bg-accent text-accent-ink" : "border-border bg-surface text-muted hover:text-ink"
          }`}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}
