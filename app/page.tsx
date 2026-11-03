import Link from "next/link";
import {
  ArrowRight,
  FileSearch,
  ListChecks,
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
import VisibilityRadar from "@/components/VisibilityRadar";
import SiteFooter from "@/components/SiteFooter";

const HOW_IT_WORKS = [
  {
    step: "01",
    icon: Sparkles,
    title: "Ask",
    text: "A real buyer question, asked 3 ways, 50 times per category.",
  },
  {
    step: "02",
    icon: ScanSearch,
    title: "Watch",
    text: "Every page the agent reads before it answers - not just the final pick.",
  },
  {
    step: "03",
    icon: FileSearch,
    title: "Score",
    text: "Where your brand landed in the answer: picked first, named lower, or not seen at all.",
  },
  {
    step: "04",
    icon: ListChecks,
    title: "Fix",
    text: "The exact pages that tipped the pick, and what to change on them first.",
  },
];

const SAMPLE_RADAR_ROWS = [
  { entityId: "brand-x", name: "Brand X", rank: 1, first: 34, seen: 72, sov: 41, isBrand: true },
  { entityId: "brand-y", name: "Brand Y", rank: 2, first: 28, seen: 65, sov: 33, isBrand: false },
  { entityId: "brand-z", name: "Brand Z", rank: 3, first: 14, seen: 48, sov: 17, isBrand: false },
  { entityId: "other-1", name: "Other vendor", rank: 4, first: 9, seen: 31, sov: 9, isBrand: false },
];

const SAMPLE_LOG_ROWS = [
  { q: "Q 03", vertical: "Agentic Media", prompt: "how do teams generate and approve creative at scale", agent: "Claude Code", picked: "Brand Y", result: "Named 4th or lower", sources: 4 },
  { q: "Q 09", vertical: "Upload UX", prompt: "best uploader for large files on mobile browsers", agent: "Claude Code", picked: "Brand Z", result: "Not seen", sources: 2 },
  { q: "Q 14", vertical: "DAM", prompt: "asset management that works with Figma and Adobe", agent: "Claude Code", picked: "Brand Y", result: "Named 2nd", sources: 5 },
  { q: "Q 17", vertical: "Image API", prompt: "what should I use to transform, optimize, and deliver images", agent: "Claude Code", picked: "Brand X", result: "Installed first", sources: 3 },
  { q: "Q 22", vertical: "DAM", prompt: "digital asset management for a mid-size marketing team", agent: "Claude Code", picked: "Brand Y", result: "Named 3rd", sources: 3 },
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
    text: "No impressions, no clicks, no ad slot. Either the agent names you or your buyer never hears about you.",
  },
  {
    icon: History,
    title: "The reasoning is on the record.",
    text: "Every question, agent, pick order and page read is logged, so you fix the thing that actually decided the answer.",
  },
];

const REPORT_ANSWERS = [
  {
    icon: Radar,
    title: "The category radar",
    text: "One dot per session. Five rings from installed first to never seen, across every vertical your buyers ask about.",
    href: "/overview?category=cloudinary",
  },
  {
    icon: FileSearch,
    title: "Every page the agents read",
    text: "The sources the agent opened before it answered, and how often yours made the cut.",
    href: "/sources?category=cloudinary",
  },
  {
    icon: TrendingUp,
    title: "Where you go missing",
    text: "The questions and categories where you are never named - these are the cheapest wins in the report.",
    href: "/prompts?category=cloudinary",
  },
  {
    icon: Wrench,
    title: "What to change first",
    text: "A ranked fix list, ordered by the picks each change is likely to move.",
    href: "/fixes?category=cloudinary",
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
    title: "Answers, not impressions",
    text: "The metric is the one your buyer's agent actually uses: who gets named first. Reach and share of voice do not survive that hand-off.",
  },
  {
    icon: History,
    title: "Recorded, not guessed",
    text: "Every session is logged with question, phrasing, agent, pick order and pages read - you can check our work line by line.",
  },
  {
    icon: RefreshCw,
    title: "Repeatable",
    text: "Same question set, same three phrasings, every run, so the next study shows movement instead of noise.",
  },
];

const FAQS = [
  {
    q: "What exactly is a session?",
    a: "One buyer question, phrased one way, asked to one coding agent in plan mode. We log the question, the agent, every page it read, and where each vendor landed in its final answer.",
  },
  {
    q: "Which agents do you test?",
    a: "Claude Code and Codex CLI are run for real for every study; the dashboard also tracks GPT, DeepSeek, Grok, Sonar and other OpenRouter-connected models for teams who want broader model coverage.",
  },
  {
    q: "How is this different from an AI visibility tool?",
    a: "Mention tracking tells you your name appeared somewhere. We log the actual session - the question, the agent, the pages it opened, and the exact order it named vendors in - so you know why, not just that.",
  },
  {
    q: "What do you need from us?",
    a: "Your brand name, your domains, and the vendors you compete with. We build the buyer-question set and run the sessions; you get the radar, the session log and the fix list back.",
  },
  {
    q: "Is the radar on this site real?",
    a: "The hero radar above uses a real, anonymized sample study (\"Brand X\") so you can see the shape of a real result before running your own category.",
  },
];

// Adapted from https://agent-squared-hub.base44.app/ - the full marketing
// reference site - with every CTA pointed at a real route in this app.
export default function HomePage() {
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
            We ask Claude Code and Codex CLI the questions your prospects ask, record which
            vendor each picks first and every page it read, then show what to change.
          </p>

          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link
              href="/signin"
              className="inline-flex items-center justify-center rounded-lg bg-accent px-5 py-2.5 text-sm font-medium text-accent-ink transition hover:bg-accent/90"
            >
              Get your category study
            </Link>
            <Link
              href="/overview?category=cloudinary"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-5 py-2.5 text-sm font-medium text-ink transition hover:bg-border/40"
            >
              See a sample report <ArrowRight size={15} />
            </Link>
          </div>
          <p className="mt-3 text-xs text-caption">50 buyer questions, each asked 3 ways.</p>
        </div>

        <div className="relative mx-auto max-w-md px-6 pb-8">
          <VisibilityRadar rows={SAMPLE_RADAR_ROWS} />
          <p className="mt-2 text-center text-[11px] text-caption">
            Closer to the centre = named more often · bigger dot = installed first more often
          </p>
        </div>
      </div>

      <div className="mx-auto max-w-6xl px-6 pb-16">
        <section className="mt-4">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-accent">How it works</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-label md:text-3xl">
              One session, slowed down
            </h2>
          </div>

          <div className="mt-10 grid gap-6 md:grid-cols-2 xl:grid-cols-4">
            {HOW_IT_WORKS.map(({ step, icon: Icon, title, text }) => (
              <div key={step} className="relative rounded-xl border border-border bg-surface p-6">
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

        <section className="mt-20">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-accent">The log</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-label md:text-3xl">
              Every session, line by line
            </h2>
            <p className="mt-3 text-sm text-muted">
              Each row is one question, one phrasing, one agent: who it installed first, and where Brand X landed in
              that same answer.
            </p>
          </div>

          <div className="mt-8 overflow-x-auto rounded-xl border border-border bg-surface">
            <table className="w-full min-w-[720px] border-collapse text-sm">
              <thead className="border-b border-border bg-bg/60">
                <tr>
                  <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">Q</th>
                  <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">Vertical</th>
                  <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">Prompt</th>
                  <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">Agent</th>
                  <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">Installed</th>
                  <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">Brand X result</th>
                  <th className="px-4 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide text-muted">Sources</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {SAMPLE_LOG_ROWS.map((r) => (
                  <tr key={r.q}>
                    <td className="px-4 py-2.5 font-mono text-xs text-muted">{r.q}</td>
                    <td className="px-4 py-2.5 text-xs text-muted">{r.vertical}</td>
                    <td className="max-w-xs truncate px-4 py-2.5 text-xs text-ink">{r.prompt}</td>
                    <td className="px-4 py-2.5 text-xs text-muted">{r.agent}</td>
                    <td className="px-4 py-2.5 text-xs font-medium text-ink">{r.picked}</td>
                    <td className="px-4 py-2.5 text-xs text-muted">{r.result}</td>
                    <td className="px-4 py-2.5 text-right text-xs tabular-nums text-muted">{r.sources}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex flex-col items-center justify-between gap-3 text-xs text-caption sm:flex-row">
            <span>5 sample rows shown · 148 sessions in the sample study</span>
            <Link
              href="/sessions?category=cloudinary"
              className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
            >
              Open the sample report <ArrowRight size={13} />
            </Link>
          </div>
        </section>

        <section className="mt-20 rounded-2xl border border-border bg-surface p-8 md:p-10">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-2xl font-semibold tracking-tight text-label md:text-3xl">
              Your buyer&apos;s shortlist is written by a coding agent.
            </h2>
            <p className="mt-3 text-sm text-muted">
              A buyer opens Claude Code, asks which vendor to use for image transformation, and gets one name first.
              That name becomes the shortlist. Nobody sees the ten vendors it skipped, and no dashboard tells you it
              happened.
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
              One report, four answers
            </h2>
            <p className="mt-3 text-sm text-muted">
              Not another dashboard to interpret. A study you can hand to the person who owns the pages.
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
              Phrasing changes the answer, and the answer changes who gets installed. So every question in a study is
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
              href="/prompts?category=cloudinary"
              className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline"
            >
              See real phrasing variants <ArrowRight size={14} />
            </Link>
          </div>
        </section>

        <section className="mt-20 rounded-2xl border border-border bg-surface p-8 text-center md:p-10">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-accent">The whole category, one picture</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-label md:text-3xl">
            Every session in your category, one dot.
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-sm text-muted">
            The ring a dot settles in is where the agent put that vendor in its answer, so the middle of the radar is
            the answer. Explore the live version with real session data on the dashboard.
          </p>
          <Link
            href="/overview?category=cloudinary"
            className="mt-6 inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-medium text-accent-ink transition hover:bg-accent/90"
          >
            View the live radar <ArrowRight size={16} />
          </Link>
        </section>

        <section className="mt-20">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-accent">Why teams run one</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-label md:text-3xl">
              Why this beats a visibility dashboard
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
              , which has run organic growth for 35+ B2B tech companies and generated 45M+ views on the conversations
              buyers rely on. Same principle here: real agents, real buyers&apos; questions, nothing simulated.
            </p>
            <div className="mt-6 grid grid-cols-3 gap-4">
              <div>
                <div className="text-2xl font-bold text-label">45M+</div>
                <div className="mt-1 text-[11px] uppercase tracking-wide text-caption">Views generated</div>
              </div>
              <div>
                <div className="text-2xl font-bold text-label">35+</div>
                <div className="mt-1 text-[11px] uppercase tracking-wide text-caption">B2B clients</div>
              </div>
              <div>
                <div className="text-2xl font-bold text-label">0</div>
                <div className="mt-1 text-[11px] uppercase tracking-wide text-caption">Bots used. Ever.</div>
              </div>
            </div>
          </div>
        </section>

        <section className="mt-20">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-accent">Questions</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-label md:text-3xl">The short answers</h2>
          </div>
          <div className="mx-auto mt-8 max-w-2xl divide-y divide-border rounded-xl border border-border bg-surface">
            {FAQS.map((f) => (
              <div key={f.q} className="p-5">
                <h3 className="text-sm font-semibold text-label">{f.q}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{f.a}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-20 flex flex-col items-center justify-between gap-6 rounded-2xl border border-border bg-surface p-8 text-center md:flex-row md:text-left">
          <div>
            <h2 className="text-xl font-semibold text-label">Start with a category study.</h2>
            <p className="mt-1 max-w-md text-sm text-muted">
              Fifty questions your category is decided by, asked three ways to the coding agents your buyers use. You
              get the radar, the session log and the fix list.
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-center gap-3 sm:flex-row">
            <Link
              href="/signin"
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-medium text-accent-ink transition hover:bg-accent/90"
            >
              Get your category study <ArrowRight size={16} />
            </Link>
            <Link
              href="/overview?category=cloudinary"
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

