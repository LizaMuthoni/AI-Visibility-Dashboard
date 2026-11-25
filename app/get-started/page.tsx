import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import { getCategory } from "@/lib/queries";

const LEARN = [
  {
    title: "Overview",
    href: "/overview",
    text: "How often coding agents recommend you first, and how often they name you at all. Start here.",
  },
  {
    title: "Competitors",
    href: "/competitors",
    text: "Who gets picked instead of you, and in which questions.",
  },
  {
    title: "Sources",
    href: "/sources",
    text: "The pages agents read before they answered, grouped by type: docs, code hosts, comparison sites and more.",
  },
  {
    title: "Prompts",
    href: "/prompts",
    text: "Every buyer question in its three phrasings, and who won each one.",
  },
  {
    title: "Sessions",
    href: "/sessions",
    text: "One agent, one question: the full answer, the vendors named in order, and every page read.",
  },
  {
    title: "Fix list",
    href: "/fixes",
    text: "A ranked list of what to change, with the evidence behind each fix. Pick a route, record where it shipped, and retest.",
  },
];

const FIRST_STEPS = [
  "Read the headline on Overview. It tells you how often agents pick you first.",
  "Open Competitors and look at who is picked ahead of you.",
  "Open one session where you were not picked. See which pages the agent read and why another vendor won.",
  "Open the top item on the Fix list and read the evidence.",
  "Ask Context Manager a question about anything you saw.",
];

const ASK = [
  {
    heading: "Who wins",
    questions: [
      "Which vendor do coding agents recommend first, and where do we rank?",
      "Which questions are we losing, and to whom?",
    ],
  },
  {
    heading: "Why",
    questions: [
      "What pages did agents read before they picked a competitor?",
      "What sources do agents cite most often when answering?",
    ],
  },
  {
    heading: "What to do",
    questions: [
      "What are the top fixes to improve our visibility?",
      "Which fix should we start with, and what would it change?",
    ],
  },
];

const GLOSSARY = [
  ["Session", "One question, asked one way, to one agent. It holds the answer, the vendors named and every page read."],
  ["Picked first", "The agent put you in position one and recommended you."],
  ["Named 2nd, 3rd, 4th+", "You appeared in the answer, but behind other vendors."],
  ["Not seen", "The agent did not name you at all."],
  ["Fix", "A specific change, with evidence, that should move you up in the answers."],
  ["Retest", "Running the same questions again after a change, to see whether it moved anything."],
];

export default async function GetStartedPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const { category = "cloudinary" } = await searchParams;
  const categoryRow = await getCategory(category);
  const brand = categoryRow?.brand ?? "your brand";
  const q = `category=${encodeURIComponent(category)}`;

  return (
    <div className="p-8">
      <PageHeader title="Get started" meta={`A short guide to AgentSq for ${brand}.`} />

      <div className="mx-auto mt-2 max-w-3xl space-y-12">
        <section>
          <h2 className="text-lg font-semibold text-label">What is AgentSq?</h2>
          <p className="mt-2 text-sm leading-6 text-muted">
            When a developer asks a coding agent which vendor to use, the agent names one first. That name becomes the
            shortlist. AgentSq asks coding agents the questions your buyers ask, records which vendor each one picks
            first and every page it read, then shows you what to change so {brand} is the one they pick.
          </p>
          <ol className="mt-4 space-y-2 text-sm text-muted">
            <li>
              <span className="font-medium text-ink">1. Ask.</span> Real buyer questions, each asked three ways.
            </li>
            <li>
              <span className="font-medium text-ink">2. Record.</span> Who each agent picked, in what order, and the pages it read.
            </li>
            <li>
              <span className="font-medium text-ink">3. Fix.</span> A ranked list of changes, with evidence, that you can carry out and retest.
            </li>
          </ol>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-label">What each page tells you</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {LEARN.map((l) => (
              <Link
                key={l.title}
                href={`${l.href}?${q}`}
                className="rounded-xl border border-border bg-surface p-4 transition hover:border-accent/50 hover:shadow-sm"
              >
                <div className="text-sm font-semibold text-ink">{l.title}</div>
                <p className="mt-1 text-xs leading-5 text-muted">{l.text}</p>
              </Link>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted">
            Use the switch at the top of the sidebar to change between <span className="font-medium text-ink">Coding agents</span>{" "}
            (the real products) and <span className="font-medium text-ink">AI models</span> (models prompted to act as a coding
            assistant). Every page follows it.
          </p>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-label">Your first ten minutes</h2>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-muted">
            {FIRST_STEPS.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-label">Not sure what to ask?</h2>
          <p className="mt-2 text-sm text-muted">
            Context Manager answers from your own sessions and cites them. Pick a question to send it.
          </p>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {ASK.map((g) => (
              <div key={g.heading}>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-accent">{g.heading}</div>
                <ul className="mt-2 space-y-2">
                  {g.questions.map((qs) => (
                    <li key={qs}>
                      <Link
                        href={`/context-manager?${q}&ask=${encodeURIComponent(qs)}`}
                        className="block rounded-lg border border-border bg-surface px-3 py-2 text-xs leading-5 text-ink transition hover:border-accent/50 hover:bg-accent-soft"
                      >
                        {qs}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-label">Words you will see</h2>
          <dl className="mt-3 divide-y divide-border rounded-xl border border-border bg-surface">
            {GLOSSARY.map(([term, def]) => (
              <div key={term} className="grid gap-1 px-4 py-3 sm:grid-cols-[10rem_1fr]">
                <dt className="text-sm font-medium text-ink">{term}</dt>
                <dd className="text-sm text-muted">{def}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="rounded-xl border border-border bg-surface p-5">
          <h2 className="text-sm font-semibold text-ink">Need a hand?</h2>
          <p className="mt-1 text-sm text-muted">
            On any fix you can ask the AgentSq team to step in. Open the Fix list and use the help option on the fix you
            want handled.
          </p>
        </section>
      </div>
    </div>
  );
}
