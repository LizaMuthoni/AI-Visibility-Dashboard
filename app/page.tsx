import Link from "next/link";
import VisibilityRadar, { type VisibilityRadarRow } from "@/components/VisibilityRadar";
import SiteFooter from "@/components/SiteFooter";
import FaqAccordion from "@/components/FaqAccordion";
import { getOverview, getVisibility } from "@/lib/metrics";
import { PUBLIC_SAMPLE_CATEGORY } from "@/lib/publicSample";
import { REQUEST_ACCESS_URL, FRAMEWORKS_URL } from "@/lib/marketingSite";

const SAMPLE = PUBLIC_SAMPLE_CATEGORY;

/** The home page tells the coding-agent story, so it reads the coding-agent view of the sample study. */
const GROUP = "coding-agent" as const;

const STEPS = [
  { step: "01", title: "Ask", text: "A real buyer question, asked 3 ways." },
  { step: "02", title: "Watch", text: "The pages the agent reads before it answers." },
  { step: "03", title: "Score", text: "Where you land: picked first, named lower, or never seen." },
  { step: "04", title: "Fix", text: "The pages that tipped the pick, and what to change on them." },
];

const SHIFT_POINTS = [
  {
    title: "The answer is the ad.",
    text: "One vendor is named first and the rest become footnotes in the same paragraph.",
  },
  {
    title: "You cannot A/B your way in.",
    text: "No impressions, no clicks, no ad slot. Either the agent names you or your buyer never hears about you.",
  },
  {
    title: "The reasoning is on the record.",
    text: "Every question, agent, pick order and page read is logged, so you fix what actually decided the answer.",
  },
];

const REPORT_ANSWERS = [
  { title: "The category radar", text: "One dot per session, from picked first to never seen." },
  { title: "Every page the agents read", text: "And how often yours made the cut." },
  { title: "Where you go missing", text: "The questions where you are never named: the cheapest wins." },
  { title: "What to change first", text: "A ranked fix list, ordered by the picks each change is likely to move." },
];

const BEATS_DASHBOARD_POINTS = [
  {
    title: "Answers, not impressions",
    text: "The metric your buyer's agent actually uses: who gets named first.",
  },
  {
    title: "Recorded, not guessed",
    text: "Every session is logged with question, phrasing, agent, pick order and pages read.",
  },
  {
    title: "Repeatable",
    text: "Same questions, same three phrasings, every run, so the next study shows movement instead of noise.",
  },
];

const FAQS = [
  {
    q: "What exactly is a session?",
    a: "One question, asked one way, to one agent. The session holds the answer, the vendors named and in what order, and every page the agent read on the way to deciding.",
  },
  {
    q: "Which agents do you test?",
    a: "Claude Code, Codex CLI and Gemini CLI, with more agents added as each study runs. When an agent returns too few sessions to rate, we mark it instead of merging it into the numbers.",
  },
  {
    q: "How is this different from an AI visibility tool?",
    a: "Those watch mentions in chat answers. We run the buying questions inside the coding agents people use to choose their stack, and record the pick order and the pages behind it. A mention is not a pick.",
  },
];

async function loadSample() {
  try {
    const [overview, visibility] = await Promise.all([getOverview(SAMPLE, GROUP), getVisibility(SAMPLE, GROUP)]);
    return { overview, visibility };
  } catch {
    return null;
  }
}

function SectionLabel({ children }: { children: string }) {
  return <p className="site-mono text-xs text-caption">{children}</p>;
}

const H2 = "mt-3 text-3xl font-extrabold leading-[1.05] tracking-[-0.03em] text-label md:text-5xl";

export default async function HomePage() {
  const sample = await loadSample();
  const overview = sample?.overview ?? null;

  const radarRows: VisibilityRadarRow[] = (sample?.visibility ?? []).slice(0, 4).map((e, i) => ({
    entityId: e.entity_id,
    name: e.name,
    rank: i + 1,
    first: Math.round(e.first_pct * 100),
    seen: Math.round(e.seen_pct * 100),
    sov: Math.round(e.sov_pct * 100),
    isBrand: e.role === "brand",
  }));

  const stats = [
    { value: overview ? String(overview.n_sessions) : "148", label: "sessions in the sample study", note: "Asked to real coding agents" },
    { value: overview ? String(overview.n_questions) : "48", label: "buyer questions per study", note: "Written in the words people type" },
    { value: "3", label: "ways each question is asked", note: "Plain, comparative, use case" },
    { value: "0", label: "guesses. Every pick is logged.", note: "Question, agent, order, pages read" },
  ];

  return (
    <main className="site-theme min-h-screen">
      <section className="border-b-2 border-border">
        <div className="mx-auto grid max-w-[1360px] items-center gap-10 px-6 py-14 md:px-10 lg:grid-cols-[1.15fr_0.85fr] lg:py-20">
          <div>
            <span className="site-tag">For API, cloud and security vendors</span>
            <h1 className="mt-7 text-5xl font-extrabold leading-[1.02] tracking-[-0.035em] text-label md:text-7xl">
              Coding agents name you.
              <br />
              Do they <span className="site-hl">pick</span> you?
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted">
              We ask Claude Code, Codex CLI and Gemini CLI the questions your prospects ask, record which vendor each
              picks first and every page it read, then show what to change.
            </p>
            <div className="mt-9 flex flex-col gap-4 sm:flex-row">
              <a href={REQUEST_ACCESS_URL} className="site-btn site-btn-primary">
                Request access
              </a>
              <Link href={`/overview?category=${SAMPLE}`} className="site-btn site-btn-secondary">
                See a sample report
              </Link>
            </div>
            <p className="site-mono mt-6 text-[11px] text-caption">48 buyer questions, each asked 3 ways · delivered as one report</p>
          </div>

          {radarRows.length > 0 && (
            <div className="site-card p-5">
              <VisibilityRadar rows={radarRows} />
              <p className="site-mono mt-3 text-center text-[10px] leading-relaxed text-caption">
                Sample study{overview ? ` · ${overview.n_sessions} sessions` : ""}
                <br />
                Closer to the centre = named more often · bigger dot = picked first more often
              </p>
            </div>
          )}
        </div>
      </section>

      <section className="border-b-2 border-border bg-surface">
        <div className="mx-auto grid max-w-[1360px] grid-cols-2 lg:grid-cols-4">
          {stats.map((s, i) => (
            <div
              key={s.label}
              className={`border-border p-6 md:p-8 ${i < 2 ? "border-b-2 lg:border-b-0" : ""} ${i % 2 === 0 ? "border-r-2" : ""} ${i < 3 ? "lg:border-r-2" : "lg:border-r-0"}`}
            >
              <div className="text-5xl font-extrabold tracking-[-0.03em] text-label md:text-6xl">{s.value}</div>
              <div className="mt-2 text-sm font-semibold text-ink">{s.label}</div>
              <div className="site-mono mt-1 text-[10px] text-caption">{s.note}</div>
            </div>
          ))}
        </div>
      </section>

      <div className="mx-auto max-w-[1360px] px-6 pb-20 md:px-10">
        <section className="mt-20">
          <SectionLabel>The shift</SectionLabel>
          <h2 className={`${H2} max-w-3xl`}>Your buyer&apos;s shortlist is written by a coding agent.</h2>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted">
            A buyer opens Claude Code, asks which vendor to use, and gets one name first. That name becomes the shortlist.
            Nobody sees the ten vendors it skipped, and no dashboard tells you it happened.
          </p>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {SHIFT_POINTS.map(({ title, text }) => (
              <div key={title} className="site-card p-6">
                <h3 className="text-xl font-extrabold tracking-tight text-label">{title}</h3>
                <p className="mt-3 text-sm leading-6 text-muted">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-24">
          <SectionLabel>A real session</SectionLabel>
          <h2 className={H2}>One session, slowed down.</h2>
          <div className="mt-10 grid gap-6 md:grid-cols-2 xl:grid-cols-4">
            {STEPS.map(({ step, title, text }) => (
              <div key={step} className="site-box p-6">
                <p className="site-mono text-xs text-ink">
                  <span className="mr-2 bg-[var(--k-site-cyan)] px-1.5 py-0.5 text-[#111]">{step}</span>
                  {title}
                </p>
                <p className="mt-4 text-sm leading-6 text-muted">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-24">
          <SectionLabel>What you get</SectionLabel>
          <h2 className={H2}>One report, four answers.</h2>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted">
            Not another dashboard to interpret. A study you can hand to the person who owns the pages.
          </p>
          <div className="mt-10 grid gap-6 md:grid-cols-2">
            {REPORT_ANSWERS.map(({ title, text }) => (
              <div key={title} className="site-card p-6">
                <h3 className="text-xl font-extrabold tracking-tight text-label">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-24">
          <SectionLabel>Why it is different</SectionLabel>
          <h2 className={`${H2} max-w-3xl`}>Why this beats a visibility dashboard.</h2>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted">
            Mention tracking tells you that your name appeared. A category study tells you what the agent decided, why,
            and which page was holding you back.
          </p>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {BEATS_DASHBOARD_POINTS.map(({ title, text }) => (
              <div key={title} className="border-l-4 border-[var(--k-site-cyan)] pl-5">
                <h3 className="text-lg font-extrabold tracking-tight text-label">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted">{text}</p>
              </div>
            ))}
          </div>

          <div className="site-box mt-12 p-8 md:p-10">
            <p className="site-mono text-[11px] text-caption">Built by Frameworks</p>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">
              AgentSq comes from the team behind{" "}
              <a href={FRAMEWORKS_URL} target="_blank" rel="noreferrer noopener" className="font-semibold text-ink underline underline-offset-4">
                frameworks.social
              </a>
              , which has run organic growth for 35+ B2B tech companies and generated 45M+ views. Real agents, real
              buyers&apos; questions, nothing simulated.
            </p>
          </div>
        </section>

        <section className="mt-24">
          <SectionLabel>Questions</SectionLabel>
          <h2 className={H2}>The short answers.</h2>
          <FaqAccordion items={FAQS} />
        </section>

        <section className="mt-24 flex flex-col items-start justify-between gap-8 border-2 border-border bg-[var(--k-site-cyan)] p-8 text-[#111] shadow-[8px_8px_0_var(--k-site-shadow)] md:flex-row md:items-center md:p-12">
          <div>
            <h2 className="text-3xl font-extrabold leading-tight tracking-[-0.03em] md:text-5xl">Start with a category study.</h2>
            <p className="mt-3 max-w-xl text-sm leading-relaxed">
              48 questions your category is decided by, asked three ways to the coding agents your buyers use. You get the
              radar, the session log and the fix list.
            </p>
            <p className="site-mono mt-4 text-[10px]">A person reads every request · we reply within 3 working days</p>
          </div>
          <div className="flex shrink-0 flex-col gap-4 sm:flex-row">
            <a href={REQUEST_ACCESS_URL} className="site-btn site-btn-primary">
              Request access
            </a>
            <Link href={`/overview?category=${SAMPLE}`} className="site-btn !bg-white !text-[#111]">
              See a sample report
            </Link>
          </div>
        </section>
      </div>

      <SiteFooter />
    </main>
  );
}
