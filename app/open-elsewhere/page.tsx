import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import FilterChips from "@/components/FilterChips";
import EmptyState from "@/components/EmptyState";
import { TableContainer, THead, TBody, TR, TH, TD } from "@/components/Table";
import OpenElsewhereButtons from "@/components/OpenElsewhereButtons";
import { getVisibilityByQuestion } from "@/lib/metrics";
import { getVerticals, getQuestions } from "@/lib/queries";

export default async function OpenElsewherePage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; vertical?: string }>;
}) {
  const { category = "cloudinary", vertical } = await searchParams;

  const verticals = await getVerticals(category);
  const byQuestion = await getVisibilityByQuestion(category);
  const byQuestionMap = new Map(byQuestion.map((q) => [q.question_id, q]));
  const questions = await getQuestions(category, vertical);

  const questionsByVertical = new Map<string, typeof questions>();
  for (const q of questions) {
    if (!questionsByVertical.has(q.vertical)) questionsByVertical.set(q.vertical, []);
    questionsByVertical.get(q.vertical)!.push(q);
  }

  const chipItems = [
    { label: "All verticals", href: `/open-elsewhere?category=${category}`, active: !vertical },
    ...verticals.map((v) => ({
      label: v.name,
      href: `/open-elsewhere?category=${category}&vertical=${v.slug}`,
      active: vertical === v.slug,
    })),
  ];

  const verticalSlugs = vertical ? [vertical] : verticals.map((v) => v.slug);

  return (
    <div className="p-8">
      <PageHeader
        title="Open Elsewhere"
        meta="Run this category's buyer questions in your own Claude or ChatGPT account, and compare the answer to what our agents found."
      />

      <div className="mb-6 rounded-lg border border-border bg-surface p-4">
        <h2 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">How it works</h2>
        <ol className="list-decimal space-y-0.5 pl-4 text-xs text-muted">
          <li>Pick a question below and click Claude or ChatGPT - we copy the prompt and open the chat in a new tab.</li>
          <li>Paste (Ctrl/Cmd+V) into the message box and send it.</li>
          <li>Click "Our result" to see what our agents found for the same question, and compare.</li>
        </ol>
      </div>

      <FilterChips items={chipItems} />

      {questions.length === 0 ? (
        <EmptyState title="No questions found" message="Ingest sessions for this category first." />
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
                      <TH className="w-44">Try it</TH>
                      <TH className="w-28">Our result</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {qs.map((q) => {
                      const sessionId = byQuestionMap.get(q.id)?.phrasings.a?.session_id;
                      return (
                        <TR key={q.id}>
                          <TD className="max-w-md text-xs text-ink" title={q.phrasing_a ?? undefined}>
                            <span className="line-clamp-2">{q.phrasing_a ?? "-"}</span>
                          </TD>
                          <TD>
                            {q.phrasing_a && <OpenElsewhereButtons prompt={q.phrasing_a} compact />}
                          </TD>
                          <TD>
                            {sessionId ? (
                              <Link
                                href={`/sessions/${sessionId}?category=${category}`}
                                className="text-xs font-medium text-accent hover:underline"
                              >
                                Our result
                              </Link>
                            ) : (
                              <span className="text-xs text-muted">no session</span>
                            )}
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
