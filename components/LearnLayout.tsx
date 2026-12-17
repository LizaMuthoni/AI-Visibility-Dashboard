import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, Sparkles } from "lucide-react";
import MoreDetail from "@/components/MoreDetail";

export interface DocLink {
  label: string;
  /** Path without the category query; it is added when rendering. */
  href: string;
  /** When set, opens the Context Manager with this question already asked. */
  ask?: string;
}

export interface DocSection {
  id: string;
  title: string;
  /** One-sentence summary shown under the title. */
  lead: string;
  paragraphs: string[];
  seeHeading?: string;
  see?: string[];
  tryIt?: string;
  links?: DocLink[];
  /** Extra content shown under the section, such as a setup panel. */
  extra?: ReactNode;
  /** With collapsed: this step starts open. */
  open?: boolean;
}

export function withCategory(href: string, category: string, ask?: string): string {
  const [path, hash] = href.split("#");
  const q = `category=${encodeURIComponent(category)}${ask ? `&ask=${encodeURIComponent(ask)}` : ""}`;
  return `${path}?${q}${hash ? `#${hash}` : ""}`;
}

/** Full-width, Microsoft Learn-style step list: text on the left, what you will find and links on the right.
 *  collapsed: each step shows only its title and summary, with the rest behind More. */
export function LearnSections({
  sections,
  category,
  stepLabel = "Step",
  collapsed = false,
}: {
  sections: DocSection[];
  category: string;
  stepLabel?: string;
  collapsed?: boolean;
}) {
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {sections.map((s, i) => {
        const heading = (
          <>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-accent">
              {stepLabel} {i + 1} of {sections.length}
            </div>
            <h2 className="mt-1 text-xl font-semibold tracking-tight text-label">{s.title}</h2>
            <p className="mt-1 text-sm font-medium text-ink">{s.lead}</p>
          </>
        );
        const paragraphs = (
          <div className="mt-3 space-y-3 text-sm leading-6 text-muted">
            {s.paragraphs.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </div>
        );
        const aside = (
          <div className="space-y-4">
            {s.see && (
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">{s.seeHeading ?? "What you will find"}</h3>
                <ul className="mt-2 space-y-1.5 text-sm text-muted">
                  {s.see.map((t) => (
                    <li key={t} className="flex gap-2">
                      <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-border-2" />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {s.tryIt && (
              <div className="flex gap-2 rounded-lg border border-accent/25 bg-accent-soft px-3 py-2.5 text-sm text-ink">
                <Sparkles size={16} className="mt-0.5 shrink-0 text-accent" />
                <span>
                  <span className="font-medium">Try it:</span> {s.tryIt}
                </span>
              </div>
            )}

            {s.links && s.links.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {s.links.map((l) => (
                  <Link
                    key={l.label}
                    href={withCategory(l.href, category, l.ask)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-border bg-bg px-3 py-1.5 text-xs font-medium text-ink transition hover:border-accent/50 hover:bg-accent-soft"
                  >
                    {l.label} <ArrowRight size={12} className="text-accent" />
                  </Link>
                ))}
              </div>
            )}
          </div>
        );
        const extra = s.extra && <div className="mt-6 border-t border-border pt-6">{s.extra}</div>;

        return (
          <section key={s.id} id={s.id} className="scroll-mt-6 rounded-xl border border-border bg-surface p-6">
            {collapsed ? (
              <>
                {heading}
                <MoreDetail label="More" openLabel="Less" className="mt-3" defaultOpen={s.open}>
                  <div className="grid gap-8 lg:grid-cols-[1.25fr_1fr]">
                    {paragraphs}
                    <div className="lg:mt-3">{aside}</div>
                  </div>
                  {extra}
                </MoreDetail>
              </>
            ) : (
              <>
                <div className="grid gap-8 lg:grid-cols-[1.25fr_1fr]">
                  <div>
                    {heading}
                    {paragraphs}
                  </div>
                  {aside}
                </div>
                {extra}
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}
