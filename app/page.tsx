import Link from "next/link";
import {
  ArrowRight,
  Bot,
  FileSearch,
  GitBranch,
  ListChecks,
  Plug,
  ScanSearch,
  Sparkles,
  Quote,
  Swords,
  History,
  Radar,
  TrendingUp,
  Wrench,
  CheckCircle2,
  RefreshCw,
} from "lucide-react";
import VisibilityRadar, { type VisibilityRadarRow } from "@/components/VisibilityRadar";
import SiteFooter from "@/components/SiteFooter";
import FaqAccordion from "@/components/FaqAccordion";
import { getOverview, getVisibility } from "@/lib/metrics";
import { getSessionsList, getQuestions } from "@/lib/queries";
import { AGENT_REGISTRY, getAgentInfo } from "@/lib/agents";
import { ordinal, truncate } from "@/lib/format";
import { PUBLIC_SAMPLE_CATEGORY } from "@/lib/publicSample";

const SAMPLE = PUBLIC_SAMPLE_CATEGORY;

const WORKFLOW = [
  {
    step: "01",
    icon: Sparkles,
    title: "Run",
    text: "We ask the questions your buyers ask, each phrased three ways, to AI models and record every session.",
  },
  {
    step: "02",
    icon: ScanSearch,
    title: "Inspect",
    text: "Open any session: the pages the model read, who it named first, and where you landed. That is the diagnosis.",
  },
  {
    step: "03",
    icon: ListChecks,
    title: "Open a fix",
    text: "Each gap becomes a ranked fix with the evidence we observed, why it matters, the expected benefit and a confidence score.",
  },
  {
    step: "04",
    icon: GitBranch,
    title: "Choose a route",
    text: "Have our agent draft it, hand a package to your own LLM, or ask the Agent Squared team to do it. Nothing is published until you approve.",
  },
  {
    step: "05",
    icon: RefreshCw,
    title: "Record and retest",
    text: "Record where the change went live, then re-run the study and compare against the baseline.",
  },
];

const ASSISTANT_STEPS = [
  "Connect ChatGPT or Claude from the Agent Squared Plugin page. It uses a token you can revoke.",
  "Your assistant lists your fixes and reads a handoff package: the evidence, your tone and publishing rules, and what done looks like.",
  "It drafts the change or does the work, then reports the draft or where it shipped back against the fix reference.",
  "You approve before anything is published, and the retest shows whether it moved.",
];

const SHORTLIST_POINTS = [
  {
    icon: Quote,
    title: "The answer is the ad.",
    text: "There is no page of blue links to compete on. One vendor is named first and the rest become footnotes in the same paragraph.",
  },
  {
    icon: Swords,
    title: "You cannot A/B your way in.",
    text: "No impressions, no clicks, no ad slot. Either the model names you or your buyer never hears about you.",
  },
  {
    icon: History,
    title: "The reasoning is on the record.",
    text: "Every question, model, pick order and page read is logged, so you fix the thing that actually decided the answer.",
  },
];

const REPORT_ANSWERS = [
  {
    icon: Radar,
    title: "Who wins, and where",
    text: "One dot per session. Five rings from recommended first to never seen, across every vertical your buyers ask about.",
    href: `/overview?category=${SAMPLE}`,
  },
  {
    icon: FileSearch,
    title: "Why: the pages models read",
    text: "The sources the model opened before it answered, and how often yours made the cut.",
    href: `/sources?category=${SAMPLE}`,
  },
  {
    icon: TrendingUp,
    title: "Where you go missing",
    text: "The questions where you are never named. These are the cheapest wins in the report.",
    href: `/prompts?category=${SAMPLE}`,
  },
  {
    icon: Wrench,
    title: "What to change first",
    text: "A ranked fix list, each with evidence, expected benefit and confidence.",
    href: `/fixes?category=${SAMPLE}`,
  },
];

const PHRASING_EXAMPLES = [
  { label: "Plain", text: "what should i use to transform, optimize, and deliver images" },
  { label: "Comparative", text: "brand x vs brand y for image transformation and cdn delivery" },
  { label: "Use case", text: "i am shipping a marketplace with heavy image uploads, which image api and upload flow should i use" },
];

const BEATS_DASHBOARD_POINTS = [
  {
    icon: CheckCircle2,
    title: "Diagnosis, not a score",
    text: "A visibility number tells you that you lost. The session log shows which pages the model read and why another vendor won.",
  },
  {
    icon: Wrench,
    title: "Fixes you can carry out",
    text: "Every gap turns into a fix with a route to get it done and a record of what shipped.",
  },
  {
    icon: RefreshCw,
    title: "Retested",
    text: "Same questions, same three phrasings, so the next study shows whether a fix moved anything.",
  },
];

const AGENT_LABELS = AGENT_REGISTRY.map((a) => a.label);

async function loadSample() {
  try {
    const [overview, visibility, sessions, questions] = await Promise.all([
      getOverview(SAMPLE),
      getVisibility(SAMPLE),
      getSessionsList(SAMPLE),
      getQuestions(SAMPLE),
    ]);
    // The study's question set, not distinct ids found in sessions: two older
    // sessions carry ids that were never in the question list.
    return { overview: overview && questions.length > 0 ? { ...overview, n_questions: questions.length } : overview, visibility, sessions };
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

  // One real session per vertical so the table shows range, not five near-duplicates.
  const seenVerticals = new Set<string>();
  const logRows = (sample?.sessions ?? [])
    .filter((s) => {
      if (seenVerticals.has(s.vertical)) return false;
      seenVerticals.add(s.vertical);
      return true;
    })
    .slice(0, 5);
  const brandName = overview?.brand_name ?? "the brand";

  const faqs = [
    {
      q: "What exactly is a session?",
      a: "One buyer question, phrased one way, asked to one AI model. We log the question, the model, every page it read, and where each vendor landed in its final answer.",
    },
    {
      q: "Which models do you test?",
      a: `New studies run on OpenRouter-hosted models: ${AGENT_LABELS.join(", ")}. ChatGPT is the priority environment. The sample study was recorded mostly with Claude Code subagents before studies moved to OpenRouter, and every session says which model produced it.`,
    },
    {
      q: "How is this different from an AI visibility tool?",
      a: "Mention tracking tells you your name appeared somewhere. We log the actual session, so you see which pages the model read and why it named another vendor, then turn that into fixes you can carry out and retest.",
    },
    {
      q: "What do you need from us?",
      a: "Your brand name, your domains, and the vendors you compete with. We build the buyer-question set and run the sessions; you get the radar, the session log and the fix list back.",
    },
    {
      q: "Can I use this from my own ChatGPT or Claude?",
      a: "Yes. Connect your assistant from the Agent Squared Plugin page. It can read your fixes and a handoff package, draft or do the work, and report back against the fix. Approval to publish stays with you.",
    },
    {
      q: "Is the sample report real?",
      a: `Yes. The radar and the session table on this page are the live ${brandName} sample study${overview ? `: ${overview.n_sessions} recorded sessions across ${overview.n_questions} buyer questions` : ""}. Open it, no sign-in needed, and check any session line by line.`,
    },
  ];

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
            See why AI models skip you.
            <br />
            Then fix it.
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-muted">
            We ask AI models the questions your buyers ask, record which vendor each one picks and every page it read,
            then give you a ranked fix list you can carry out and retest.
          </p>

          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link
              href="/study"
              className="inline-flex items-center justify-center rounded-lg bg-accent px-5 py-2.5 text-sm font-medium text-accent-ink transition hover:bg-accent/90"
            >
              Get your category study
            </Link>
            <Link
              href="/case-study/cloudinary-video"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-5 py-2.5 text-sm font-medium text-ink transition hover:bg-border/40"
            >
              See a sample report <ArrowRight size={15} />
            </Link>
          </div>
          {overview && (
            <p className="mt-3 text-xs text-caption">
              The sample study: {overview.n_questions} buyer questions, each asked 3 ways, {overview.n_sessions} recorded sessions.
            </p>
          )}
        </div>

        {radarRows.length > 0 && (
          <div className="relative mx-auto max-w-md px-6 pb-8">
            <VisibilityRadar rows={radarRows} />
            <p className="mt-2 text-center text-[11px] text-caption">
              The live {brandName} sample · closer to the centre = named more often · bigger dot = recommended first more often
            </p>
          </div>
        )}
      </div>

      <div className="mx-auto max-w-6xl px-6 pb-16">
        <section className="mt-4">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-accent">How it works</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-label md:text-3xl">
              From a lost answer to a fix that shipped
            </h2>
          </div>

          <div className="mt-10 grid gap-4 md:grid-cols-2 xl:grid-cols-5">
            {WORKFLOW.map(({ step, icon: Icon, title, text }) => (
              <div key={step} className="relative rounded-xl border border-border bg-surface p-5">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-bold text-accent-ink">
                    {step}
                  </div>
                  <Icon size={18} className="text-accent" />
                </div>
                <h3 className="mt-4 text-base font-semibold text-label">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-20 rounded-2xl border border-border bg-surface p-8 md:p-10">
          <div className="grid gap-8 md:grid-cols-2 md:items-center">
            <div>
              <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.14em] text-accent">
                <Plug size={14} /> Use it from your own assistant
              </div>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight text-label md:text-3xl">
                Work the fix list from ChatGPT or Claude
              </h2>
              <p className="mt-3 text-sm text-muted">
                You do not have to live in our dashboard. Connect the assistant you already use and it works the same
                fixes, with the same evidence and the same rules.
              </p>
              <Link
                href="/signin?next=/agentsq-plugin"
                className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
              >
                <Bot size={15} /> Set up the Agent Squared Plugin <ArrowRight size={14} />
              </Link>
            </div>
            <ol className="space-y-3">
              {ASSISTANT_STEPS.map((s, i) => (
                <li key={s} className="flex gap-3 text-sm text-muted">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent/15 text-xs font-semibold text-accent">
                    {i + 1}
                  </span>
                  <span className="pt-0.5">{s}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {logRows.length > 0 && (
          <section className="mt-20">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-xs font-medium uppercase tracking-[0.14em] text-accent">Inspect</p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight text-label md:text-3xl">
                Every session, line by line
              </h2>
              <p className="mt-3 text-sm text-muted">
                Each row is a real session from the {brandName} sample: one question, one phrasing, one model, who it
                recommended first, and where {brandName} landed in that same answer.
              </p>
            </div>

            <div className="mt-8 overflow-x-auto rounded-xl border border-border bg-surface">
              <table className="w-full min-w-[720px] border-collapse text-sm">
                <thead className="border-b border-border bg-bg/60">
                  <tr>
                    <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">Vertical</th>
                    <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">Prompt</th>
                    <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">Model</th>
                    <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">Recommended first</th>
                    <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">{brandName} result</th>
                    <th className="px-4 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide text-muted">Sources</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {logRows.map((r) => (
                    <tr key={r.session_id}>
                      <td className="px-4 py-2.5 text-xs text-muted">{r.vertical}</td>
                      <td className="max-w-xs truncate px-4 py-2.5 text-xs text-ink">
                        <Link href={`/sessions/${r.session_id}?category=${SAMPLE}`} className="hover:text-accent hover:underline">
                          {truncate(r.prompt, 90)}
                        </Link>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-muted">{getAgentInfo(r.agent).label}</td>
                      <td className="px-4 py-2.5 text-xs font-medium text-ink">{r.winner ?? "None"}</td>
                      <td className="px-4 py-2.5 text-xs text-muted">
                        {r.brand_position === null ? "Not seen" : r.brand_position === 1 ? "Recommended first" : `Named ${ordinal(r.brand_position)}`}
                      </td>
                      <td className="px-4 py-2.5 text-right text-xs tabular-nums text-muted">{r.n_sources}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex flex-col items-center justify-between gap-3 text-xs text-caption sm:flex-row">
              <span>
                {logRows.length} sessions shown{overview ? ` · ${overview.n_sessions} in the sample study` : ""}
              </span>
              <Link
                href={`/sessions?category=${SAMPLE}`}
                className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
              >
                Open the sample report <ArrowRight size={13} />
              </Link>
            </div>
          </section>
        )}

        <section className="mt-20 rounded-2xl border border-border bg-surface p-8 md:p-10">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-2xl font-semibold tracking-tight text-label md:text-3xl">
              Your buyer&apos;s shortlist is written by an AI model.
            </h2>
            <p className="mt-3 text-sm text-muted">
              A buyer asks an AI model which vendor to use for image transformation and gets one name first. That name
              becomes the shortlist. Nobody sees the ten vendors it skipped, and no dashboard tells you it happened.
            </p>
          </div>
          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {SHORTLIST_POINTS.map(({ icon: Icon, title, text }) => (
              <div key={title}>
                <Icon size={18} className="text-accent" />
                <h3 className="mt-3 text-sm font-semibold text-label">{title}</h3>
                <p className="mt-2 text-xs leading-6 text-muted">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-20">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-accent">What you get</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-label md:text-3xl">
              One report: the diagnosis and the fixes
            </h2>
            <p className="mt-3 text-sm text-muted">
              Not another dashboard to interpret. A study you can hand to the person who owns the pages, open to anyone
              without signing in.
            </p>
          </div>
          <div className="mt-10 grid gap-6 md:grid-cols-2">
            {REPORT_ANSWERS.map(({ icon: Icon, title, text, href }) => (
              <Link
                key={title}
                href={href}
                className="group rounded-xl border border-border bg-surface p-6 transition hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-md"
              >
                <Icon size={18} className="text-accent" />
                <h3 className="mt-3 flex items-center gap-1.5 text-base font-semibold text-label">
                  {title}
                  <ArrowRight size={14} className="text-muted transition group-hover:translate-x-0.5 group-hover:text-accent" />
                </h3>
                <p className="mt-2 text-sm leading-6 text-muted">{text}</p>
              </Link>
            ))}
          </div>
        </section>

        <section className="mt-20">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-accent">One question, three doors</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-label md:text-3xl">
              The same question, asked three ways
            </h2>
            <p className="mt-3 text-sm text-muted">
              Phrasing changes the answer, and the answer changes who gets recommended. So every question in a study is
              asked plainly, comparatively, and as a live use case.
            </p>
          </div>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {PHRASING_EXAMPLES.map((p) => (
              <div key={p.label} className="rounded-xl border border-border bg-surface p-5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-accent">{p.label}</p>
                <p className="mt-2 text-sm italic leading-relaxed text-ink">&ldquo;{p.text}&rdquo;</p>
              </div>
            ))}
          </div>
          <div className="mt-5 text-center">
            <Link
              href={`/prompts?category=${SAMPLE}`}
              className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline"
            >
              See real phrasing variants <ArrowRight size={14} />
            </Link>
          </div>
        </section>

        <section className="mt-20">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-accent">Why teams run one</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-label md:text-3xl">
              Diagnosis and fixes, not a visibility dashboard
            </h2>
          </div>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {BEATS_DASHBOARD_POINTS.map(({ icon: Icon, title, text }) => (
              <div key={title}>
                <Icon size={18} className="text-accent" />
                <h3 className="mt-3 text-sm font-semibold text-label">{title}</h3>
                <p className="mt-2 text-xs leading-6 text-muted">{text}</p>
              </div>
            ))}
          </div>

          <div className="mt-12 rounded-2xl border border-border bg-surface p-8 text-center">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-caption">Built by Frameworks</p>
            <p className="mx-auto mt-2 max-w-xl text-sm text-muted">
              Agent Squared comes from the team behind{" "}
              <a
                href="https://frameworks.social/"
                target="_blank"
                rel="noreferrer noopener"
                className="font-medium text-accent hover:underline"
              >
                frameworks.social
              </a>
              . Here is what the sample study contains, straight from the data.
            </p>
            {overview && (
              <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">
                <div>
                  <div className="text-2xl font-bold text-label">{overview.n_sessions}</div>
                  <div className="mt-1 text-[11px] uppercase tracking-wide text-caption">Recorded sessions</div>
                </div>
                <div>
                  <div className="text-2xl font-bold text-label">{overview.n_questions}</div>
                  <div className="mt-1 text-[11px] uppercase tracking-wide text-caption">Buyer questions</div>
                </div>
                <div>
                  <div className="text-2xl font-bold text-label">{overview.n_agents}</div>
                  <div className="mt-1 text-[11px] uppercase tracking-wide text-caption">Models</div>
                </div>
                <div>
                  <div className="text-2xl font-bold text-label">{overview.n_sites_read}</div>
                  <div className="mt-1 text-[11px] uppercase tracking-wide text-caption">Distinct sites read</div>
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="mt-20">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-accent">Questions</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-label md:text-3xl">The short answers</h2>
          </div>
          <FaqAccordion items={faqs} />
        </section>

        <section className="mt-20 flex flex-col items-center justify-between gap-6 rounded-2xl border border-border bg-surface p-8 text-center md:flex-row md:text-left">
          <div>
            <h2 className="text-xl font-semibold text-label">Start with a category study.</h2>
            <p className="mt-1 max-w-md text-sm text-muted">
              The questions your category is decided by, each asked three ways to the AI models your buyers use. You get
              the radar, the session log and the fix list.
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-center gap-3 sm:flex-row">
            <Link
              href="/study"
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-medium text-accent-ink transition hover:bg-accent/90"
            >
              Get your category study <ArrowRight size={16} />
            </Link>
            <Link
              href={`/overview?category=${SAMPLE}`}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-border bg-bg px-5 py-2.5 text-sm font-medium text-ink transition hover:bg-border/40"
            >
              See a sample report
            </Link>
          </div>
        </section>
      </div>

      <SiteFooter />
    </main>
  );
}
