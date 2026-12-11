import { DEFAULT_CATEGORY } from "@/lib/defaultCategory";
import PageHeader from "@/components/PageHeader";
import FilterChips from "@/components/FilterChips";
import EmptyState, { NO_STUDY_YET_MESSAGE, NO_STUDY_ACTION } from "@/components/EmptyState";
import { TableContainer, THead, TBody, TR, TH, TD } from "@/components/Table";
import AgentSqSandboxButtons from "@/components/AgentSqSandboxButtons";
import { Swords } from "lucide-react";
import { getVerticals, getQuestions } from "@/lib/queries";
import { requireFeature } from "@/lib/featureGate";

const STEPS = [
  { title: "Pick a prompt", body: "Choose any developer prompt below, then click Claude or ChatGPT - the prompt is copied and the chat opens in a new tab." },
  { title: "Paste and send", body: "Paste (Ctrl/Cmd+V) into the message box and send it, exactly as a developer would." },
  { title: "Compare the answer", body: "See how that model's choice stacks up against what AgentSq already tracks for this category." },
];

export default async function AgentSqSandboxPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; vertical?: string }>;
}) {
  const { category = DEFAULT_CATEGORY, vertical } = await searchParams;
  await requireFeature("sandbox", category);

  const verticals = await getVerticals(category);
  const questions = await getQuestions(category, vertical);

  const questionsByVertical = new Map<string, typeof questions>();
  for (const q of questions) {
    if (!questionsByVertical.has(q.vertical)) questionsByVertical.set(q.vertical, []);
    questionsByVertical.get(q.vertical)!.push(q);
  }

  const chipItems = [
    { label: "All verticals", href: `/agentsq-sandbox?category=${category}`, active: !vertical },
    ...verticals.map((v) => ({
      label: v.name,
      href: `/agentsq-sandbox?category=${category}&vertical=${v.slug}`,
      active: vertical === v.slug,
    })),
  ];

  const verticalSlugs = vertical ? [vertical] : verticals.map((v) => v.slug);

  return (
    <div className="p-8">
      <PageHeader
        title="AgentSq Sandbox"
        meta="Run this category's developer prompts in your own Claude, ChatGPT, or another LLM, and compare the answer."
      />

      <div className="mb-6 overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
        <div className="flex items-center gap-2.5 border-b border-border bg-bg px-5 py-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-soft">
            <Swords className="h-4 w-4 text-accent" />
          </div>
          <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">How it works</h2>
        </div>
        <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-3">
          {STEPS.map((s, i) => (
            <div key={s.title} className="flex gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[10px] font-bold text-accent">
                {i + 1}
              </span>
              <div>
                <div className="text-xs font-semibold text-ink">{s.title}</div>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">{s.body}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      <FilterChips items={chipItems} />

      {questions.length === 0 ? (
        <EmptyState title="No questions found" message={NO_STUDY_YET_MESSAGE} action={NO_STUDY_ACTION} />
      ) : (
        <div className="space-y-8">
          {verticalSlugs.map((slug) => {
            const qs = questionsByVertical.get(slug);
            if (!qs || qs.length === 0) return null;
            const meta = verticals.find((v) => v.slug === slug);

            return (
              <section key={slug}>
                <h2 className="mb-2 text-sm font-semibold text-ink">{meta?.name ?? slug}</h2>
                <TableContainer>
                  <THead>
                    <TR>
                      <TH>Prompt</TH>
                      <TH className="w-64">Try it</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {qs.map((q) => {
                      return (
                        <TR key={q.id}>
                          <TD className="max-w-md text-xs text-ink" title={q.phrasing_a ?? undefined}>
                            <span className="line-clamp-2">{q.phrasing_a ?? "-"}</span>
                          </TD>
                          <TD>
                            {q.phrasing_a && <AgentSqSandboxButtons prompt={q.phrasing_a} compact />}
                          </TD>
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
    </div>
  );
}
