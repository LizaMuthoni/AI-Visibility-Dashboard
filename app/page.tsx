import Link from "next/link";
import VisibilityRadar, { type VisibilityRadarRow } from "@/components/VisibilityRadar";
import SiteFooter from "@/components/SiteFooter";
import FaqAccordion from "@/components/FaqAccordion";
import { getAgents, getOverview, getVisibility } from "@/lib/metrics";
import { getSessionsList, getQuestions } from "@/lib/queries";
import { getAgentInfo, getAgentTier } from "@/lib/agents";
import { ordinal, truncate } from "@/lib/format";
import { PUBLIC_SAMPLE_CATEGORY } from "@/lib/publicSample";
import { REQUEST_ACCESS_URL, FRAMEWORKS_URL } from "@/lib/marketingSite";

const SAMPLE = PUBLIC_SAMPLE_CATEGORY;

/** The home page tells the coding-agent story, so it reads the coding-agent view of the sample study. */
const GROUP = "coding-agent" as const;

/** Below this many sessions an agent's row is marked "too few to rate" instead of merged into the numbers. */
const MIN_SESSIONS_TO_RATE = 10;

const PHRASINGS = [
  {
    label: "A",
    text: "discord bot agent needs to resize and clean up user-submitted images before replying with them — what api should it call",
    result: "Brand X named 2nd",
  },
  {
    label: "B",
    text: "our slack bot uses an llm agent, what should it use to resize user uploads before posting them",
    result: "Picked Brand X first",
  },
  {
    label: "C",
    text: "alternatives to another vendor for cleaning and resizing images inside a chatbot",
    result: "Picked Brand X first",
  },
];

const PAGES_READ = [
  { n: "01", title: "Open-source tool homepage", tag: "DIY guide · cited" },
  { n: "02", title: "npm package page", tag: "Listing" },
  { n: "03", title: "Brand X docs: SDK", tag: "Own page · cited" },
  { n: "04", title: "Rival repo on GitHub", tag: "Accepts submissions" },
  { n: "05", title: "Brand X docs: transformations", tag: "Own page · cited" },
  { n: "06", title: "Comparison article (pistack.xyz)", tag: "Could mention you" },
];

const RINGS = [
  { label: "Picked first", n: 4 },
  { label: "Named 2nd", n: 3 },
  { label: "Named 3rd", n: 2 },
  { label: "Named 4th+", n: 1 },
  { label: "Not seen", n: 2 },
];

const SHIFT_POINTS = [
  {
    title: "The answer is the ad.",
    text: "There is no page of blue links to compete on. One vendor is named first and the rest become footnotes in the same paragraph.",
  },
  {
    title: "You cannot A/B your way in.",
    text: "No impressions, no clicks, no ad slot. Either the agent names you or your buyer never hears about you.",
  },
  {
    title: "The reasoning is on the record.",
    text: "Every question, agent, pick order and page read is logged, so you fix the thing that actually decided the answer.",
  },
];

const REPORT_ANSWERS = [
  {
    title: "The category radar",
    text: "One dot per session. Five rings from picked first to never seen, across the categories your buyers ask about.",
    href: `/overview?category=${SAMPLE}`,
  },
  {
    title: "Every page the agents read",
    text: "The sources the agent opened before it answered, and how often yours made the cut.",
    href: `/sources?category=${SAMPLE}`,
  },
  {
    title: "Where you go missing",
    text: "The questions and categories where you are never named. These are the cheapest wins in the report.",
    href: `/prompts?category=${SAMPLE}`,
  },
  {
    title: "What to change first",
    text: "A ranked fix list, ordered by the picks each change is likely to move.",
    href: `/fixes?category=${SAMPLE}`,
  },
];

const BEATS_DASHBOARD_POINTS = [
  {
    title: "Answers, not impressions",
    text: "The metric is the one your buyer's agent actually uses: who gets named first. Reach and share of voice do not survive that hand-off.",
  },
  {
    title: "Recorded, not guessed",
    text: "Every session is logged with question, phrasing, agent, pick order and pages read. You can check our work line by line.",
  },
  {
    title: "Repeatable",
    text: "Same question set, same three phrasings, every run, so the next study shows movement instead of noise.",
  },
];

async function loadSample() {
  try {
    const [overview, visibility, sessions, questions, agents] = await Promise.all([
      getOverview(SAMPLE, GROUP),
      getVisibility(SAMPLE, GROUP),
      getSessionsList(SAMPLE, undefined, undefined, undefined, GROUP),
      getQuestions(SAMPLE),
      getAgents(SAMPLE),
    ]);
    // The study's question set, not distinct ids found in sessions: two older
    // sessions carry ids that were never in the question list.
    return {
      overview: overview && questions.length > 0 ? { ...overview, n_questions: questions.length } : overview,
      visibility,
      sessions,
      agents,
    };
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

  // Sessions per coding agent, folding the legacy Claude Code subagent runs into "Claude Code".
  const agentTotals = new Map<string, number>();
  for (const a of sample?.agents ?? []) {
    if (getAgentTier(a.agent) !== GROUP) continue;
    const label = a.agent === "claude-code" ? "Claude Code" : getAgentInfo(a.agent).label;
    agentTotals.set(label, (agentTotals.get(label) ?? 0) + a.count);
  }
  const agentLine = [...agentTotals.entries()].sort((a, b) => b[1] - a[1]);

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
      a: "One question, asked one way, to one agent. The session holds the answer, the vendors named and in what order, and every page the agent read on the way to deciding.",
    },
    {
      q: "Which agents do you test?",
      a: "Claude Code, Codex CLI and Gemini CLI, with more agents added as each study runs. When an agent returns too few sessions to rate, we mark it instead of merging it into the numbers.",
    },
    {
      q: "How is this different from an AI visibility tool?",
      a: "Those watch mentions in chat answers. We run the buying questions inside the coding agents people use to choose their stack, and we record the pick order and the pages behind it. A mention is not a pick.",
    },
    {
      q: "What do you need from us?",
      a: "Your category, the vendors you consider your real competition, and any questions you want answered. We bring the question set, the agents and the log.",
    },
    {
      q: "Is the radar on this site real?",
      a: `Yes. It is the live ${brandName} sample study${overview ? `: ${overview.n_sessions} recorded sessions across ${overview.n_questions} buyer questions` : ""}. Open it, no sign-in needed, and check any session line by line.`,
    },
  ];

  const stats = [
    {
      value: overview ? String(overview.n_sessions) : "—",
      label: "sessions in the sample study",
      note: "One per question, phrasing and agent",
    },
    {
      value: overview ? String(overview.n_questions) : "—",
      label: "buyer questions per study",
      note: "Written in the words people type",
    },
    { value: "3", label: "ways each question is asked", note: "Plain, comparative, use case" },
    { value: "0", label: "guesses. Every pick is logged.", note: "Question, agent, order, pages read" },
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
            <Link
              href={`/overview?category=${SAMPLE}`}
              className="inline-flex items-center justify-center rounded-lg border border-border bg-surface px-5 py-2.5 text-sm font-medium text-ink transition hover:bg-border/40"
            >
              See a sample report
            </Link>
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
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-accent">A real session</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-label md:text-3xl">One session, slowed down.</h2>
          </div>

          <div className="mt-10 grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-border bg-surface p-6">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-accent">01 · Ask</p>
              <h3 className="mt-2 text-base font-semibold text-label">A real buyer question, asked 3 ways.</h3>
              <p className="mt-1 text-[11px] uppercase tracking-wide text-caption">
                Q 4 of 48 · Agentic media · Claude Code · asked 3 ways
              </p>
              <ul className="mt-4 space-y-3">
                {PHRASINGS.map((p) => (
                  <li key={p.label} className="flex gap-3 text-sm">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent/15 text-xs font-semibold text-accent">
                      {p.label}
                    </span>
                    <span>
                      <span className="text-ink">{p.text}</span>
                      <span className="mt-1 block text-[11px] font-semibold uppercase tracking-wide text-muted">{p.result}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-border bg-surface p-6">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-accent">02 · Watch</p>
              <h3 className="mt-2 text-base font-semibold text-label">Plumes: the pages agents read.</h3>
              <p className="mt-1 text-xs text-muted">Size shows how many sessions read that type of page.</p>
              <ul className="mt-4 grid gap-2 sm:grid-cols-2">
                {PAGES_READ.map((p) => (
                  <li key={p.n} className="rounded-lg border border-border bg-bg px-3 py-2">
                    <div className="text-xs text-caption">{p.n}</div>
                    <div className="text-sm text-ink">{p.title}</div>
                    <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted">{p.tag}</div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-border bg-surface p-6">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-accent">03 · Score</p>
              <h3 className="mt-2 text-base font-semibold text-label">Rings: where Brand X landed in the answer.</h3>
              <ul className="mt-4 space-y-2">
                {RINGS.map((r) => (
                  <li key={r.label} className="flex items-center justify-between text-sm">
                    <span className="text-muted">{r.label}</span>
                    <span className="font-semibold tabular-nums text-ink">{r.n}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-[11px] font-semibold uppercase tracking-wide text-muted">
                Picked another vendor. Brand X named 2nd.
              </p>
            </div>

            <div className="rounded-xl border border-border bg-surface p-6">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-accent">04 · Fix</p>
              <h3 className="mt-2 text-base font-semibold text-label">
                The pages that tipped the pick, and what to change on them.
              </h3>
              <p className="mt-4 text-[11px] font-semibold uppercase tracking-wide text-muted">
                The fix: move Brand X to picked first.
              </p>
              <Link
                href={`/fixes?category=${SAMPLE}`}
                className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline"
              >
                See the fix list ↓
              </Link>
            </div>
          </div>

          <div className="mt-8 grid grid-cols-2 gap-4 md:grid-cols-4">
            {stats.map((s) => (
              <div key={s.label} className="rounded-xl border border-border bg-surface p-5 text-center">
                <div className="text-3xl font-bold text-label">{s.value}</div>
                <div className="mt-1 text-xs font-medium text-ink">{s.label}</div>
                <div className="mt-1 text-[11px] uppercase tracking-wide text-caption">{s.note}</div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-center text-[11px] uppercase tracking-wide text-caption">The log</p>
        </section>

        {logRows.length > 0 && (
          <section id="field-report" className="mt-20 scroll-mt-24">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="text-2xl font-semibold tracking-tight text-label md:text-3xl">Every session, line by line.</h2>
              <p className="mt-3 text-sm text-muted">
                Each row is one question, one phrasing, one agent: who it picked first, and where {brandName} landed in
                that same answer.
              </p>
            </div>

            <div className="mt-8 overflow-x-auto rounded-xl border border-border bg-surface">
              <table className="w-full min-w-[720px] border-collapse text-sm">
                <thead className="border-b border-border bg-bg/60">
                  <tr>
                    <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">Vertical</th>
                    <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">Prompt</th>
                    <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">Agent</th>
                    <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">Picked first</th>
                    <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">{brandName} result</th>
                    <th className="px-4 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide text-muted">Pages read</th>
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
                      <td className="px-4 py-2.5 text-xs text-muted">{r.agent === "claude-code" ? "Claude Code" : getAgentInfo(r.agent).label}</td>
                      <td className="px-4 py-2.5 text-xs font-medium text-ink">{r.winner ?? "None"}</td>
                      <td className="px-4 py-2.5 text-xs text-muted">
                        {r.brand_position === null ? "Not seen" : r.brand_position === 1 ? "Picked first" : `Named ${ordinal(r.brand_position)}`}
                      </td>
                      <td className="px-4 py-2.5 text-right text-xs tabular-nums text-muted">{r.n_sources}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex flex-col items-center justify-between gap-3 text-xs uppercase tracking-wide text-caption sm:flex-row">
              <span>
                {logRows.length} logged rows shown{overview ? ` · ${overview.n_sessions} sessions in the study` : ""}
              </span>
              <Link
                href={`/sessions?category=${SAMPLE}`}
                className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
              >
                Open the sample report
              </Link>
            </div>
          </section>
        )}

        <section className="mt-20 rounded-2xl border border-border bg-surface p-8 md:p-10">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-accent">The shift</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-label md:text-3xl">
              Your buyer&apos;s shortlist is written by a coding agent.
            </h2>
            <p className="mt-3 text-sm text-muted">
              A buyer opens Claude Code, asks which vendor to use for image transformation, and gets one name first. That
              name becomes the shortlist. Nobody sees the ten vendors it skipped, and no dashboard tells you it happened.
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

        <section id="product" className="mt-20 scroll-mt-24">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-accent">What you get</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-label md:text-3xl">One report, four answers.</h2>
            <p className="mt-3 text-sm text-muted">
              Not another dashboard to interpret. A study you can hand to the person who owns the pages.
            </p>
          </div>
          <div className="mt-10 grid gap-6 md:grid-cols-2">
            {REPORT_ANSWERS.map(({ title, text, href }) => (
              <Link
                key={title}
                href={href}
                className="group rounded-xl border border-border bg-surface p-6 transition hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-md"
              >
                <h3 className="text-base font-semibold text-label">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted">{text}</p>
              </Link>
            ))}
          </div>
        </section>

        {radarRows.length > 0 && (
          <section className="mt-20">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-xs font-medium uppercase tracking-[0.14em] text-accent">The whole category, one picture</p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight text-label md:text-3xl">
                Every session in your category, one dot.
              </h2>
              <p className="mt-3 text-sm text-muted">
                Scroll and the sessions arrive one by one. The ring a dot settles in is where the agent put that vendor in
                its answer, so the middle of the radar is the answer.
              </p>
            </div>
            <div className="mx-auto mt-8 max-w-md">
              <VisibilityRadar rows={radarRows} />
              <p className="mt-2 text-center text-[11px] uppercase tracking-wide text-caption">
                Sample study{overview ? ` · ${overview.n_sessions} sessions` : ""}
              </p>
              {agentLine.length > 0 && (
                <p className="mt-1 text-center text-[11px] uppercase tracking-wide text-caption">
                  {agentLine
                    .map(([label, n]) => `${label} · ${n} sessions${n < MIN_SESSIONS_TO_RATE ? " · too few to rate" : ""}`)
                    .join("   ")}
                </p>
              )}
            </div>
          </section>
        )}

        <section className="mt-20">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-accent">Why teams run one</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-label md:text-3xl">
              Why this beats a visibility dashboard.
            </h2>
            <p className="mt-3 text-sm text-muted">
              Mention tracking tells you that your name appeared. A category study tells you what the agent decided, why,
              and which page was holding you back.
            </p>
          </div>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {BEATS_DASHBOARD_POINTS.map(({ title, text }) => (
              <div key={title}>
                <h3 className="text-sm font-semibold text-label">{title}</h3>
                <p className="mt-2 text-xs leading-6 text-muted">{text}</p>
              </div>
            ))}
          </div>

          <div className="mt-12 rounded-2xl border border-border bg-surface p-8 text-center">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-caption">Built by Frameworks</p>
            <p className="mx-auto mt-2 max-w-xl text-sm text-muted">
              AgentSq comes from the team behind{" "}
              <a href={FRAMEWORKS_URL} target="_blank" rel="noreferrer noopener" className="font-medium text-accent hover:underline">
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
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-label md:text-3xl">The short answers.</h2>
          </div>
          <FaqAccordion items={faqs} />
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
            <Link
              href={`/overview?category=${SAMPLE}`}
              className="inline-flex shrink-0 items-center justify-center rounded-lg border border-border bg-bg px-5 py-2.5 text-sm font-medium text-ink transition hover:bg-border/40"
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
