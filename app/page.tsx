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

  return (
    <main className="min-h-screen bg-bg text-ink">
      <div className="relative overflow-hidden">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-32 left-1/2 h-96 w-[64rem] -translate-x-1/2 rounded-full bg-accent/10 blur-3xl"
        />
        <div className="relative mx-auto max-w-5xl px-6 pb-4 pt-16 text-center">
          <div className="mx-auto mb-5 inline-flex items-center rounded-full border border-accent/30 bg-accent-soft px-3 py-1 text-xs font-medium text-accent">
            For API, cloud and security vendors
          </div>
          <h1 className="mx-auto max-w-3xl text-4xl font-bold tracking-tight text-label md:text-6xl">
            Coding agents name you.
            <br />
            Do they pick you?
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-muted">
            We ask Claude Code, Codex CLI and Gemini CLI the questions your prospects ask, record which vendor each
            picks first and every page it read, then show what to change.
          </p>

          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <a
              href={REQUEST_ACCESS_URL}
              className="inline-flex items-center justify-center rounded-lg bg-accent px-5 py-2.5 text-sm font-medium text-accent-ink transition hover:bg-accent/90"
            >
              Request access
            </a>
          </div>
          <p className="mt-3 text-xs uppercase tracking-wide text-caption">
            50 buyer questions, each asked 3 ways · delivered as one report
          </p>
        </div>

        {radarRows.length > 0 && (
          <div className="relative mx-auto max-w-md px-6 pb-8">
            <VisibilityRadar rows={radarRows} />
            <p className="mt-2 text-center text-[11px] text-caption">
              Sample study{overview ? ` · ${overview.n_sessions} sessions` : ""} · closer to the centre = named more often ·
              bigger dot = picked first more often
            </p>
          </div>
        )}
      </div>

      <div className="mx-auto max-w-6xl px-6 pb-16">
        <section className="mt-4">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-2xl font-semibold tracking-tight text-label md:text-3xl">One session, slowed down.</h2>
          </div>
          <div className="mt-8 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {STEPS.map(({ step, title, text }) => (
              <div key={step} className="rounded-xl border border-border bg-surface p-5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-accent">
                  {step} · {title}
                </p>
                <p className="mt-2 text-sm leading-6 text-muted">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-20 rounded-2xl border border-border bg-surface p-8 md:p-10">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-2xl font-semibold tracking-tight text-label md:text-3xl">
              Your buyer&apos;s shortlist is written by a coding agent.
            </h2>
            <p className="mt-3 text-sm text-muted">
              A buyer asks Claude Code which vendor to use and gets one name first. That name becomes the shortlist.
              Nobody sees the ten vendors it skipped, and no dashboard tells you it happened.
            </p>
          </div>
          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {SHIFT_POINTS.map(({ title, text }) => (
              <div key={title}>
                <h3 className="text-sm font-semibold text-label">{title}</h3>
                <p className="mt-2 text-xs leading-6 text-muted">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-20">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-2xl font-semibold tracking-tight text-label md:text-3xl">One report, four answers.</h2>
            <p className="mt-3 text-sm text-muted">
              Not another dashboard to interpret. A study you can hand to the person who owns the pages.
            </p>
          </div>
          <div className="mt-8 grid gap-4 md:grid-cols-2">
            {REPORT_ANSWERS.map(({ title, text }) => (
              <div key={title} className="rounded-xl border border-border bg-surface p-5">
                <h3 className="text-base font-semibold text-label">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-20">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-2xl font-semibold tracking-tight text-label md:text-3xl">
              Why this beats a visibility dashboard.
            </h2>
            <p className="mt-3 text-sm text-muted">
              Mention tracking tells you that your name appeared. A category study tells you what the agent decided, why,
              and which page was holding you back.
            </p>
          </div>
          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {BEATS_DASHBOARD_POINTS.map(({ title, text }) => (
              <div key={title}>
                <h3 className="text-sm font-semibold text-label">{title}</h3>
                <p className="mt-2 text-xs leading-6 text-muted">{text}</p>
              </div>
            ))}
          </div>

          <div className="mt-10 rounded-2xl border border-border bg-surface p-8 text-center">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-caption">Built by Frameworks</p>
            <p className="mx-auto mt-2 max-w-xl text-sm text-muted">
              AgentSq comes from the team behind{" "}
              <a href={FRAMEWORKS_URL} target="_blank" rel="noreferrer noopener" className="font-medium text-accent hover:underline">
                frameworks.social
              </a>
              , which has run organic growth for 35+ B2B tech companies and generated 45M+ views. Real agents, real
              buyers&apos; questions, nothing simulated.
            </p>
          </div>
        </section>

        <section className="mt-20">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-2xl font-semibold tracking-tight text-label md:text-3xl">The short answers.</h2>
          </div>
          <FaqAccordion items={FAQS} />
        </section>

        <section className="mt-20 flex flex-col items-center justify-between gap-6 rounded-2xl border border-border bg-surface p-8 text-center md:flex-row md:text-left">
          <div>
            <h2 className="text-xl font-semibold text-label">Start with a category study.</h2>
            <p className="mt-1 max-w-md text-sm text-muted">
              Fifty questions your category is decided by, asked three ways to the coding agents your buyers use. You get
              the radar, the session log and the fix list.
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-center gap-3 sm:flex-row">
            <a
              href={REQUEST_ACCESS_URL}
              className="inline-flex shrink-0 items-center justify-center rounded-lg bg-accent px-5 py-2.5 text-sm font-medium text-accent-ink transition hover:bg-accent/90"
            >
              Request access
            </a>
          </div>
        </section>
      </div>

      <SiteFooter />
    </main>
  );
}
