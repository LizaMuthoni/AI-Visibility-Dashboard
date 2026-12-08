import SiteFooter from "@/components/SiteFooter";
import FaqAccordion from "@/components/FaqAccordion";
import { REQUEST_ACCESS_URL } from "@/lib/marketingSite";

// The app's public home page is the short version of the website's home page (agentsq.co).
// Keep the copy in step with site/index.html in the website repo.

const SAMPLE_REPORT_URL = `${REQUEST_ACCESS_URL}?want=sample-report`;

const DIFFERENT = [
  {
    step: "01",
    title: "Done-for-you implementation",
    text: "Our team ships the MCP servers, repos, docs and quick starts that get you installed.",
  },
  {
    step: "02",
    title: "Runs inside Claude Code",
    text: "A harness inside the coding agents your team already uses, not another dashboard.",
  },
  {
    step: "03",
    title: "Agent-ready docs",
    text: "Short blocks with the error, the fix and the expected outcome: the format coding agents act on.",
  },
  { step: "04", title: "GEO included", text: "AI search visibility comes with it, at no extra cost." },
];

const STEPS = [
  { step: "01", title: "Build", text: "A builder prompts a new build, the way a developer would type it into a coding agent." },
  { step: "02", title: "Analyse", text: "We follow the process that comes next: what the agent searched, read and weighed." },
  { step: "03", title: "Score", text: "Whether you were installed, or only considered." },
  {
    step: "04",
    title: "Fix",
    text: "We help build what's missing in your product, GitHub, MCPs and docs, so you're chosen in future builds.",
  },
];

const REPORT = [
  { step: "01", text: "Where your product is installed, where it's only considered, and where it's missing." },
  { step: "02", text: "Who gets installed instead, and what made the agent choose them." },
  { step: "03", text: "A ranked fix list: what to build or change, where and why." },
];

const FAQS = [
  {
    q: "What is agent-to-agent decision-making?",
    a: "More and more software is built by coding agents. When a builder prompts a new build, the agent decides which products the build needs and installs them, with no person choosing from a list. Agent-to-agent decision-making is that choice: one agent picking another company's product, API or tool. AgentSq is built to measure it and to help you win it.",
  },
  {
    q: "How is it different from GEO?",
    a: "GEO tracks whether an AI assistant mentions you when a person asks it a question. AgentSq measures installs, not recommendations: what a coding agent actually installs during a real build, why it chose that product, and what to change so it chooses you. GEO is included at no extra cost.",
  },
  {
    q: "Why does it matter today?",
    a: "Coding agents are writing a growing share of new software, and they choose the tools while they build. If an agent considers your product but installs another, you lose that developer before they ever reach your site, and no analytics tool shows it. The choices agents make now become the defaults in future builds.",
  },
];

function SectionLabel({ children }: { children: string }) {
  return <p className="site-mono text-xs text-caption">{children}</p>;
}

const H2 = "mt-3 text-3xl font-extrabold leading-[1.05] tracking-[-0.03em] text-label md:text-5xl";

export default function HomePage() {
  return (
    <main className="site-theme min-h-screen">
      <section className="border-b-2 border-border">
        <div className="mx-auto max-w-[1360px] px-6 py-14 md:px-10 lg:py-20">
          <h1 className="max-w-5xl text-5xl font-extrabold leading-[1.02] tracking-[-0.035em] text-label md:text-7xl">
            Coding agents can name you, but do they <span className="site-hl">install</span> you?
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-muted">
            AgentSq makes sure autonomous coding agents install your product for the use cases that matter. We show what
            they choose, why, and what to change so they choose you.
          </p>
          <div className="mt-9 flex flex-col gap-4 sm:flex-row">
            <a href={REQUEST_ACCESS_URL} className="site-btn site-btn-primary">
              Request access
            </a>
            <a href={SAMPLE_REPORT_URL} className="site-btn site-btn-secondary">
              Get a sample report
            </a>
          </div>
          <p className="site-mono mt-6 text-[11px] text-caption">Your sample report: builder prompts, three builds, one report.</p>
          <p className="site-mono mt-2 text-[11px] text-caption">A person reads every request · we reply within 3 working days</p>
        </div>
      </section>

      <div className="mx-auto max-w-[1360px] px-6 pb-20 md:px-10">
        <section className="mt-20">
          <SectionLabel>How we&apos;re different</SectionLabel>
          <h2 className={H2}>Installs, done for you</h2>
          <div className="mt-10 grid gap-6 md:grid-cols-2 xl:grid-cols-4">
            {DIFFERENT.map(({ step, title, text }) => (
              <div key={step} className="site-box p-6">
                <p className="site-mono text-xs text-ink">
                  <span className="mr-2 bg-[var(--k-site-cyan)] px-1.5 py-0.5 text-[#111]">{step}</span>
                </p>
                <h3 className="mt-4 text-lg font-extrabold tracking-tight text-label">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-24">
          <SectionLabel>The shift</SectionLabel>
          <h2 className={`${H2} max-w-3xl`}>No shortlist. The agent installs.</h2>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted">
            A builder opens Claude Code and prompts a new build. The agent works out what the build needs, chooses a product
            and installs it before it writes the code.
          </p>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted">
            There&apos;s no shortlist and no human in the loop, just the agent deciding. Often it skips every vendor and builds
            the thing itself. The install is what counts, and almost nobody measures it.
          </p>
        </section>

        <section className="mt-24">
          <SectionLabel>How it works</SectionLabel>
          <h2 className={H2}>Build, analyse, score, fix</h2>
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
          <SectionLabel>Why it&apos;s different</SectionLabel>
          <h2 className={`${H2} max-w-3xl`}>Installs, not recommendations</h2>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted">
            Traditional GEO tells you whether you made the shortlist, or led it. AgentSq tells you whether you were chosen
            and installed, and what&apos;s holding you back.
          </p>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted">
            In an early media API test, coding agents considered the best-known vendor in 71% of video API sessions, and
            planned to install it in none. AgentSq shows you both, plus who got installed instead, and why.
          </p>
        </section>

        <section className="mt-24">
          <SectionLabel>What you get</SectionLabel>
          <h2 className={H2}>Your report</h2>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {REPORT.map(({ step, text }) => (
              <div key={step} className="site-card p-6">
                <p className="site-mono text-xs text-ink">
                  <span className="mr-2 bg-[var(--k-site-cyan)] px-1.5 py-0.5 text-[#111]">{step}</span>
                </p>
                <p className="mt-4 text-sm leading-6 text-muted">{text}</p>
              </div>
            ))}
          </div>
          <p className="mt-8 max-w-2xl text-base leading-relaxed text-muted">
            AgentSq is a harness that plugs into your existing systems and agents, like Claude. No new dashboard to check every
            day. Get results, pull fixes and track their status from there. AgentSq drafts fix copy in your brand&apos;s tone,
            and nothing is published until a person approves it.
          </p>
        </section>

        <section className="mt-24">
          <SectionLabel>Questions</SectionLabel>
          <h2 className={H2}>The short answers</h2>
          <FaqAccordion items={FAQS} />
        </section>

        <section className="mt-24 flex flex-col items-start justify-between gap-8 border-2 border-border bg-[var(--k-site-cyan)] p-8 text-[#111] shadow-[8px_8px_0_var(--k-site-shadow)] md:flex-row md:items-center md:p-12">
          <div>
            <h2 className="text-3xl font-extrabold leading-tight tracking-[-0.03em] md:text-5xl">See which builds install you</h2>
            <p className="mt-3 max-w-xl text-sm leading-relaxed">Builder prompts, three builds, one report.</p>
            <p className="site-mono mt-4 text-[10px]">A person reads every request · we reply within 3 working days</p>
          </div>
          <div className="flex shrink-0">
            <a href={REQUEST_ACCESS_URL} className="site-btn site-btn-primary">
              Get your report today
            </a>
          </div>
        </section>
      </div>

      <SiteFooter />
    </main>
  );
}
