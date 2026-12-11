import Link from "next/link";
import { ArrowRight, Layers } from "lucide-react";
import VisibilityBar from "@/components/VisibilityBar";
import EmptyState from "@/components/EmptyState";
import type { VerticalRow, QuestionRow } from "@/lib/queries";

/** The shape of one use case in getVisibilityByVertical (only the fields this section reads). */
export interface UseCaseVisibility {
  vertical: string;
  label: string;
  brand_rank: number | null;
  n_sessions: number;
  entities: { entity_id: string; name: string; first_pct: number; seen_pct: number }[];
}

const STACK_CLOUDS = [
  { id: "aws", label: "AWS" },
  { id: "azure", label: "Azure" },
  { id: "gcp", label: "GCP" },
];

/**
 * JA-13: the use cases come first, so a client sees what we tested before any numbers.
 * Each card shows the prompt a developer typed into the coding agent (from the prompts we
 * ran), not a summary question, and where the brand lands for it.
 */
export default function UseCasesSection({
  category,
  brandEntityId,
  byVertical,
  verticals,
  questions,
}: {
  category: string;
  brandEntityId: string;
  byVertical: UseCaseVisibility[];
  verticals: VerticalRow[];
  questions: QuestionRow[];
}) {
  const verticalBySlug = new Map(verticals.map((v) => [v.slug, v]));
  const questionsByVertical = new Map<string, QuestionRow[]>();
  for (const q of questions) {
    const list = questionsByVertical.get(q.vertical) ?? [];
    list.push(q);
    questionsByVertical.set(q.vertical, list);
  }

  return (
    <section className="space-y-4">
      <div id="usecases" className="scroll-mt-6">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">What we tested</div>
        <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-ink">Use cases and the developer prompts</h2>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted">
          Each use case is a prompt a developer types into a coding agent. The agent decides what to install; we record it. Below each
          prompt is where the brand lands.
        </p>
      </div>

      {byVertical.length === 0 ? (
        <EmptyState title="No use cases ingested" />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {byVertical.map((v) => {
            const meta = verticalBySlug.get(v.vertical);
            const prompts = questionsByVertical.get(v.vertical) ?? [];
            const first = prompts.find((q) => q.phrasing_a);
            const isTop = v.brand_rank === 1;
            const badgeStyle = isTop
              ? "bg-neutral-soft text-muted border-border"
              : v.brand_rank
              ? "bg-warning/20 text-warning-ink border-warning/40"
              : "bg-rival-soft text-rival-ink border-rival/40";
            return (
              <div key={v.vertical} className="flex flex-col rounded-lg border border-border bg-surface p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-ink">{meta?.name ?? v.vertical}</div>
                    {meta?.audience && <div className="text-xs text-muted">{meta.audience}</div>}
                  </div>
                  <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium ${badgeStyle}`}>{v.label}</span>
                </div>
                <div className="mt-3 rounded-md border border-border bg-bg px-3 py-2">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-caption">Developer prompt</div>
                  <p className="mt-1 font-mono text-xs leading-snug text-ink">{first?.phrasing_a ?? meta?.headline_question ?? "No prompt recorded yet"}</p>
                  {prompts.length > 1 && (
                    <Link
                      href={`/prompts?category=${category}&vertical=${v.vertical}`}
                      className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline"
                    >
                      All {prompts.length} prompts for this use case <ArrowRight size={11} />
                    </Link>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-caption">Same prompt on</span>
                  {STACK_CLOUDS.map((c) => (
                    <Link
                      key={c.id}
                      href={`/context-manager?category=${category}&compare=cloud&cloud=${c.id}`}
                      className="rounded-full border border-border px-2 py-0.5 text-[11px] font-medium text-muted hover:border-accent/50 hover:text-accent"
                    >
                      {c.label}
                    </Link>
                  ))}
                </div>
                <div className="mt-3 flex-1 space-y-0.5">
                  {v.entities.slice(0, 6).map((e) => (
                    <VisibilityBar
                      key={e.entity_id}
                      name={e.name}
                      firstPct={e.first_pct}
                      seenPct={e.seen_pct}
                      highlight={e.entity_id === brandEntityId}
                      compact
                    />
                  ))}
                </div>
                <div className="mt-2 text-[11px] text-muted">{v.n_sessions} sessions</div>
              </div>
            );
          })}
        </div>
      )}

      <Link
        href={`/context-manager?category=${category}`}
        className="flex items-start gap-3 rounded-lg border border-border bg-surface p-4 hover:border-accent/50 hover:bg-bg"
      >
        <Layers size={18} className="mt-0.5 shrink-0 text-accent" />
        <span>
          <span className="flex items-center gap-1 text-sm font-semibold text-ink">
            Compare by tech stack <ArrowRight size={12} />
          </span>
          <span className="mt-0.5 block text-xs leading-snug text-muted">
            The same prompts, run inside AWS, Azure and GCP company setups, so you can see how the install changes with the stack.
          </span>
        </span>
      </Link>
    </section>
  );
}
