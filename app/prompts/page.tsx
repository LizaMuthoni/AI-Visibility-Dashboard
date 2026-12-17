import { DEFAULT_CATEGORY } from "@/lib/defaultCategory";
import { considered } from "@/lib/outcomes";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import AssistantEntry from "@/components/AssistantEntry";
import FilterChips from "@/components/FilterChips";
import RankBadge from "@/components/RankBadge";
import EmptyState, { NO_STUDY_YET_MESSAGE, NO_STUDY_ACTION } from "@/components/EmptyState";
import Collapsible from "@/components/Collapsible";
import InlineFixCard from "@/components/InlineFixCard";
import { TableContainer, THead, TBody, TR, TH, TD } from "@/components/Table";
import { getOverview, getVisibilityByVertical, getVisibilityByQuestion } from "@/lib/metrics";
import { getVerticals, getQuestions, getFixes } from "@/lib/queries";
import { pickRelevantFixes } from "@/lib/fixMatching";
import { pct } from "@/lib/format";
import { currentGroup } from "@/lib/agentGroupServer";
import { getSession } from "@/lib/auth/session";
import { loadPromptOverrides } from "@/lib/promptOverridesServer";
import { applyPromptOverrides } from "@/lib/promptOverrides";
import { AddPromptButton, PromptActions, PromptStatusBadge } from "@/components/PromptEditor";

const PHRASING_KEYS = ["a", "b", "c"] as const;

export default async function PromptsPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; vertical?: string }>;
}) {
  const { category = DEFAULT_CATEGORY, vertical } = await searchParams;
  const group = await currentGroup();

  const [overview, verticals, byVertical, byQuestion, ingested, fixes, overrides, session] = await Promise.all([
    getOverview(category, group),
    getVerticals(category),
    getVisibilityByVertical(category, group),
    getVisibilityByQuestion(category, group),
    getQuestions(category, vertical),
    getFixes(category),
    loadPromptOverrides(category),
    getSession(),
  ]);
  // JA-09: the client's edits over the prompts as last ingested, so a change shows straight away.
  const questions = applyPromptOverrides(ingested, overrides, { includeOff: true }).filter((q) => !vertical || q.vertical === vertical);
  const canEdit = !!session && session.role !== "viewer";
  const byVerticalMap = new Map(byVertical.map((v) => [v.vertical, v]));
  const byQuestionMap = new Map(byQuestion.map((q) => [q.question_id, q]));

  const questionsByVertical = new Map<string, typeof questions>();
  for (const q of questions) {
    if (!questionsByVertical.has(q.vertical)) questionsByVertical.set(q.vertical, []);
    questionsByVertical.get(q.vertical)!.push(q);
  }

  const relevantFixes = pickRelevantFixes(fixes, ["question", "buyer", "prompt", "phrasing", "intent"]);

  const chipItems = [
    { label: "All verticals", href: `/prompts?category=${category}`, active: !vertical },
    ...verticals.map((v) => ({
      label: v.name,
      href: `/prompts?category=${category}&vertical=${v.slug}`,
      active: vertical === v.slug,
    })),
  ];

  const verticalSlugs = vertical ? [vertical] : verticals.map((v) => v.slug);

  return (
    <div className="p-8">
      <PageHeader
        title="Prompts"
        meta={
          canEdit
            ? "Every build prompt, in its three phrasings, and who won each one. Edit a prompt, turn one off or add your own: the next run uses the new list."
            : "Every build prompt, in its three phrasings, and who won each one."
        }
        right={<AssistantEntry category={category} returnPath={`/prompts?category=${category}`} topic="the developer prompts and who won each" />}
      />
      <FilterChips items={chipItems} />

      {questions.length === 0 ? (
        <EmptyState title="No questions found" message={NO_STUDY_YET_MESSAGE} action={NO_STUDY_ACTION} />
      ) : (
        <div className="space-y-8">
          {verticalSlugs.map((slug) => {
            const qs = questionsByVertical.get(slug);
            if (!qs || qs.length === 0) return null;
            const meta = verticals.find((v) => v.slug === slug);
            const summary = byVerticalMap.get(slug);
            const brand = summary?.entities.find((e) => e.entity_id === overview?.brand_entity_id);

            return (
              <section key={slug}>
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-3">
                    <h2 className="text-sm font-semibold text-ink">{meta?.name ?? slug}</h2>
                    {canEdit && <AddPromptButton category={category} vertical={slug} verticalName={meta?.name ?? slug} />}
                  </div>
                  {brand && (
                    <span className="text-xs text-muted">
                      brand: {pct(brand.first_pct)} installed · {pct(considered(brand.seen_pct, brand.first_pct))} considered
                    </span>
                  )}
                </div>
                <TableContainer>
                  <THead>
                    <TR>
                      <TH>Phrasing A</TH>
                      <TH>Phrasing B</TH>
                      <TH>Phrasing C</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {qs.map((q) => {
                      const result = byQuestionMap.get(q.id);
                      const texts = { a: q.phrasing_a, b: q.phrasing_b, c: q.phrasing_c } as const;
                      return (
                        <TR key={q.id} className={q.status === "off" ? "opacity-50" : undefined}>
                          {PHRASING_KEYS.map((k) => {
                            const cell = result?.phrasings[k];
                            const text = texts[k];
                            const many = (cell?.n_sessions ?? 1) > 1;
                            return (
                              <TD key={k} className="max-w-[260px] align-top">
                                <div className="mb-1.5 line-clamp-3 text-xs text-ink" title={text ?? undefined}>
                                  {text ?? "-"}
                                </div>
                                {/* The Question column is hidden; its status and edit controls sit with Phrasing A. */}
                                {k === "a" && (
                                  <div className="mb-1.5 empty:hidden">
                                    <PromptStatusBadge status={q.status} />
                                    {canEdit && <PromptActions category={category} prompt={q} />}
                                  </div>
                                )}
                                {!cell ? (
                                  <span className="text-xs text-muted">no session</span>
                                ) : (
                                  <Link
                                    href={`/sessions/${cell.session_id}?category=${category}`}
                                    className="block space-y-1 hover:underline"
                                  >
                                    <div className="truncate text-xs font-medium text-ink">{cell.winner ?? "-"}</div>
                                    {many ? (
                                      <div className="text-[11px] text-muted">
                                        installed in {cell.winner_count}/{cell.n_sessions} sessions · brand installed {cell.brand_first_count}/
                                        {cell.n_sessions}
                                      </div>
                                    ) : (
                                      <RankBadge position={cell.brand_position} />
                                    )}
                                  </Link>
                                )}
                              </TD>
                            );
                          })}
                        </TR>
                      );
                    })}
                  </TBody>
                </TableContainer>
              </section>
            );
          })}
        </div>
      )}

      {relevantFixes.length > 0 && (
        <div className="mt-6">
          <Collapsible
            title="Relevant fixes"
            meta={
              <Link
                href={`/fixes?category=${category}`}
                className="flex items-center gap-1 text-xs font-medium text-accent hover:underline"
              >
                View fix list
              </Link>
            }
          >
            <div className="space-y-2">
              {relevantFixes.map((f) => (
                <InlineFixCard key={f.id} fix={f} brand={overview?.brand_name ?? category} category={category} />
              ))}
            </div>
          </Collapsible>
        </div>
      )}
    </div>
  );
}
