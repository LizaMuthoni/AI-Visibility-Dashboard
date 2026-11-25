import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import { getCategory } from "@/lib/queries";

interface DocLink {
  label: string;
  /** Path without the category query; it is added when rendering. */
  href: string;
  /** When set, opens the Context Manager with this question already asked. */
  ask?: string;
}

interface DocSection {
  id: string;
  title: string;
  /** One-sentence summary shown under the title. */
  lead: string;
  paragraphs: string[];
  seeHeading?: string;
  see?: string[];
  tryIt?: string;
  links: DocLink[];
}

function buildSections(brand: string): DocSection[] {
  return [
    {
      id: "what-is-agentsq",
      title: "What AgentSq measures",
      lead: "Whether coding agents name your brand when a developer asks which service to use, and why or why not.",
      paragraphs: [
        `When a developer asks a coding agent for a service to use, the agent names one first, and that name becomes the shortlist. AgentSq asks coding agents the same questions your buyers ask, records which vendor each one picks, and keeps every page the agent read on the way. It then turns the gaps into a ranked list of fixes for ${brand}.`,
        "The product follows one loop: ask, record, diagnose, fix, retest. Every page in the sidebar belongs to one step of that loop.",
      ],
      seeHeading: "The loop",
      see: [
        "Ask: real buyer questions, each asked three ways, to real coding agents.",
        "Record: who each agent named, in what order, and every page it opened.",
        "Diagnose: who wins instead of you, what they read, and where you are missing.",
        "Fix: a ranked list of changes, each with evidence from the sessions.",
        "Retest: run the same questions again to see whether the answer moved.",
      ],
      links: [{ label: "Open the Overview", href: "/overview" }],
    },
    {
      id: "overview",
      title: "Start with the Overview",
      lead: "One page that tells you where you win, where you lose and what to do first.",
      paragraphs: [
        "The Overview opens with a short briefing written from your data: a one-line verdict, the scenarios you are winning, the scenarios you need to fix, and the three fixes to start with. Below it, the scoreboard shows how often you were picked first, named behind someone else, or not named at all.",
        "The diagnosis section explains why you were not picked: who was picked instead, what type of pages the agent read in those answers, and whether it ever opened your own site. Each lost question links straight to the session so you can read the agent's reasoning.",
      ],
      seeHeading: "What you will find",
      see: [
        "The briefing: verdict, winning scenarios, losing scenarios and the first three fixes.",
        "The scoreboard: picked first, named at all, not named, split by coding agent.",
        "The diagnosis: who wins instead of you, what agents read, which questions you lost.",
        "The top five fixes inline, with a link to the full fix list.",
        "Visibility detail: the full ranking, scenario by scenario, and the pages read.",
      ],
      tryIt: "Read the briefing, then open the diagnosis and click one lost question.",
      links: [
        { label: "Open the Overview", href: "/overview" },
        { label: "Ask: why are we not picked first?", href: "/context-manager", ask: `Why are coding agents not picking ${brand} first, and what should we fix first?` },
      ],
    },
    {
      id: "key-concepts",
      title: "Understand the numbers",
      lead: "Four outcomes, and why small samples need care.",
      paragraphs: [
        "Every answer lands in one of three outcomes. Picked first means the agent put you in position one and recommended you. Named, but behind means you appeared, but another vendor ranked higher. Not named means the answer never mentions you.",
        "Picked first is a recommendation, not an install. AgentSq runs agents in plan mode, so the agent says what it would use and how, but does not execute the plan. The Overview shows how many plans included a concrete install snippet, which is the closest signal to a real install.",
        "Percentages depend on how many answers sit behind them. With only a handful of answers, one answer moves a figure a lot. The Overview flags small samples and the per-agent table shows how many answers each row has.",
      ],
      seeHeading: "Terms",
      see: [
        "Session: one question, asked one way, to one agent. It holds the answer, the vendors named and every page read.",
        "Picked first / Recommended first: position one, framed as the recommendation.",
        "Named at all (Seen): the brand appears anywhere in the answer.",
        "Share of voice: your share of all first-place recommendations.",
        "Fix: a specific change, with evidence, that should move you up.",
        "Retest: run the same questions again after a change.",
      ],
      links: [{ label: "See the scoreboard", href: "/overview#scoreboard" }],
    },
    {
      id: "agents-and-models",
      title: "Coding agents and AI models",
      lead: "Two groups of answers, kept separate on purpose.",
      paragraphs: [
        "Coding agents are the real products developers use, such as Claude Code, Codex, Gemini CLI and Cursor, each run through its own tooling. AI models are language models prompted to behave like a coding assistant. The first group tells you what developers actually get; the second shows how the underlying models think.",
        "Use the switch at the top of the sidebar to change group. Every page follows it. The Coding agents and AI models pages show each agent or model on its own.",
      ],
      links: [
        { label: "Open Coding agents", href: "/coding-agents" },
        { label: "Open AI models", href: "/models" },
      ],
    },
    {
      id: "competitors",
      title: "Competitors: who is picked instead",
      lead: "The vendors that win the answers you lose.",
      paragraphs: [
        `Open a competitor to see which questions they win, how often agents name them, and the pages that led agents to them. Comparing a winner's profile with ${brand}'s shows what the agent had to go on.`,
      ],
      seeHeading: "What you will find",
      see: [
        "A ranking of every tracked vendor by how often it is picked first.",
        "Per competitor: wins by scenario, sources that mention them, and sessions to read.",
        "Roles: your brand, competitors, do-it-yourself options and platforms that agents mention.",
      ],
      tryIt: "Open the top competitor and compare the sources agents read for them with yours.",
      links: [
        { label: "Open Competitors", href: "/competitors" },
        { label: "Ask: who beats us and where?", href: "/context-manager", ask: "Which questions are we losing, and to whom?" },
      ],
    },
    {
      id: "sources-and-pages",
      title: "Sources and Pages: what agents read",
      lead: "The sites and exact pages behind each recommendation.",
      paragraphs: [
        "Sources groups the sites agents opened by type: your own site, rival sites, docs, code hosts, package registries, community sites, comparison articles and more. A source you are missing from is a place where an agent can learn about a rival and not about you.",
        "Pages goes one level down to the exact URLs fetched most often and who the agent recommended after reading them. The relevant fixes for each page sit beside it.",
      ],
      seeHeading: "What you will find",
      see: [
        "Share of sessions in which each site was opened.",
        "A type tag on every site, so you can see where agents look first.",
        "The pages that most often precede a recommendation of a rival.",
      ],
      tryIt: "Open Sources and filter to rival sites to see where competitors are being read.",
      links: [
        { label: "Open Sources", href: "/sources" },
        { label: "Open Pages", href: "/pages" },
        { label: "Ask: what do agents read before they pick a rival?", href: "/context-manager", ask: "What pages did agents read before they picked a competitor?" },
      ],
    },
    {
      id: "prompts-and-sessions",
      title: "Prompts and Sessions: the evidence",
      lead: "Every question we asked and every answer we got.",
      paragraphs: [
        "Prompts lists every buyer question in its three phrasings and shows who won each one. Sessions lists each individual agent run. Open one to read the plan, the vendors named in order, the searches the agent made and the pages it opened.",
        "When a number on the Overview surprises you, a session is where you check it. Every claim in the product traces back to one.",
      ],
      links: [
        { label: "Open Prompts", href: "/prompts" },
        { label: "Open Sessions", href: "/sessions" },
      ],
    },
    {
      id: "fixes",
      title: "Fix list: what to change",
      lead: "A ranked list of changes with the evidence behind each.",
      paragraphs: [
        "Each fix says what to change, why, which pages agents relied on and what you can expect. Fixes are tagged by where they apply: on your own site, on a rival's listing, on a place you can publish to, or on a listing you control.",
        "Work them top down. You can mark a fix open, in progress or done, record where it shipped, and choose how it gets done: hand it to a coding agent, run it in your own LLM with the AgentSq Plugin, or ask the AgentSq team to take it on.",
      ],
      seeHeading: "What you will find",
      see: [
        "A rank, a title, the action, the reason and the pages behind it.",
        "A status and a place to record where the change shipped.",
        "A measured outcome after a retest. Done does not mean improved until a retest says so.",
      ],
      tryIt: "Open the first fix, read the evidence, then choose how to carry it out.",
      links: [
        { label: "Open the Fix list", href: "/fixes" },
        { label: "Ask: which fix should we start with?", href: "/context-manager", ask: "Which fix should we start with, and what would it change?" },
      ],
    },
    {
      id: "context-manager",
      title: "Context Manager: ask in plain English",
      lead: "A chat that answers from your own sessions and cites them.",
      paragraphs: [
        "The Context Manager reads the sessions, mentions and sources behind your numbers and answers questions about them. It cites the sessions it used, so you can open the evidence. It works for both groups; the answer follows the group you have selected.",
        "The empty state shows a visibility radar. Click any vendor on it to ask about them. Each button below sends a ready-made question.",
      ],
      seeHeading: "Good first questions",
      see: [
        "Which vendor do coding agents recommend first, and where do we rank?",
        "What sources do agents cite most often when answering?",
        "What are the top fixes to improve our visibility?",
      ],
      links: [
        { label: "Which vendor is recommended first?", href: "/context-manager", ask: "Which vendor do coding agents recommend first, and where do we rank?" },
        { label: "What do agents cite?", href: "/context-manager", ask: "What sources do agents cite most often when answering?" },
        { label: "What are the top fixes?", href: "/context-manager", ask: "What are the top fixes to improve our visibility?" },
      ],
    },
    {
      id: "sandbox-and-plugin",
      title: "AgentSq Sandbox and Plugin",
      lead: "Try the questions yourself, and bring AgentSq into your own tools.",
      paragraphs: [
        "The Sandbox gives you this category's buyer questions to paste into your own Claude, ChatGPT or another LLM, so you can compare what you get with what AgentSq recorded.",
        "The Plugin brings AgentSq into your own ChatGPT or Claude, so you can work on fixes where you already work.",
      ],
      links: [
        { label: "Open the Sandbox", href: "/agentsq-sandbox" },
        { label: "Open the Plugin", href: "/agentsq-plugin" },
      ],
    },
    {
      id: "experiments",
      title: "Experiments: test a change",
      lead: "Check that a change moves the answer before you roll it out.",
      paragraphs: [
        "Experiments test versions of your docs and quick-starts with coding agents. Each version gets the same tasks and the same search results, and only the docs differ, so any change in the outcome comes from the docs.",
        "Use this to compare a rewrite with what you have now before you publish it.",
      ],
      links: [{ label: "Open Experiments", href: "/experiments" }],
    },
    {
      id: "approvals",
      title: "Approvals: control what changes",
      lead: "Review any action that touches your systems before it runs.",
      paragraphs: [
        "When a fix would change something in a customer system, the action waits here. You can inspect the checks that run before it executes and roll back an action that has completed.",
      ],
      links: [{ label: "Open Approvals", href: "/approvals" }],
    },
    {
      id: "routine",
      title: "Putting it together: a working routine",
      lead: "A simple loop to run each time new results arrive.",
      paragraphs: [
        "Read the briefing on the Overview. Open the diagnosis and one lost session. Take the top fix from the list and carry it out. Record where it shipped. When the next results arrive, check whether the answer moved, and move on to the next fix.",
        "If you are ever unsure what to do next, ask the Context Manager. It is built for exactly that.",
      ],
      links: [
        { label: "Start at the Overview", href: "/overview" },
        { label: "Ask the Context Manager", href: "/context-manager" },
      ],
    },
  ];
}

function withCategory(href: string, category: string, ask?: string): string {
  const [path, hash] = href.split("#");
  const q = `category=${encodeURIComponent(category)}${ask ? `&ask=${encodeURIComponent(ask)}` : ""}`;
  return `${path}?${q}${hash ? `#${hash}` : ""}`;
}

export default async function GetStartedPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const { category = "cloudinary" } = await searchParams;
  const categoryRow = await getCategory(category);
  const brand = categoryRow?.brand ?? "your brand";
  const sections = buildSections(brand);

  return (
    <div className="p-8">
      <PageHeader title="Get started" meta={`A guide to AgentSq for ${brand}, from the Overview to experiments.`} />

      <div className="mx-auto mt-2 grid max-w-6xl gap-10 lg:grid-cols-[14rem_1fr]">
        <nav aria-label="In this guide" className="hidden lg:block">
          <div className="sticky top-6">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">In this guide</div>
            <ol className="mt-3 space-y-1 border-l border-border">
              {sections.map((s, i) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="-ml-px block border-l-2 border-transparent py-1 pl-3 text-xs leading-snug text-muted hover:border-accent hover:text-ink">
                    <span className="mr-1.5 tabular-nums text-caption">{i + 1}.</span>
                    {s.title}
                  </a>
                </li>
              ))}
            </ol>
          </div>
        </nav>

        <div className="min-w-0 max-w-3xl">
          <section className="rounded-xl border border-border bg-surface p-5">
            <h2 className="text-sm font-semibold text-ink">In this guide you will learn how to</h2>
            <ul className="mt-2 grid gap-1.5 text-sm text-muted sm:grid-cols-2">
              {[
                "Read the Overview and know what to do first",
                "Tell who beats you, and where",
                "See what agents read before they decide",
                "Work through the fix list",
                "Ask questions of your own data",
                "Test a change before you publish it",
              ].map((o) => (
                <li key={o} className="flex gap-2">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                  {o}
                </li>
              ))}
            </ul>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href={withCategory("/overview", category)} className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink hover:opacity-90">
                Go to the Overview <ArrowRight size={12} />
              </Link>
              <a href="#fixes" className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-ink hover:bg-bg">
                Jump to fixes
              </a>
            </div>
          </section>

          <div className="mt-10 space-y-14">
            {sections.map((s, i) => {
              const next = sections[i + 1];
              return (
                <section key={s.id} id={s.id} className="scroll-mt-6">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-accent">Step {i + 1} of {sections.length}</div>
                  <h2 className="mt-1 text-xl font-semibold tracking-tight text-label">{s.title}</h2>
                  <p className="mt-1 text-sm font-medium text-ink">{s.lead}</p>
                  <div className="mt-3 space-y-3 text-sm leading-6 text-muted">
                    {s.paragraphs.map((p) => (
                      <p key={p}>{p}</p>
                    ))}
                  </div>

                  {s.see && (
                    <div className="mt-4">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">{s.seeHeading ?? "What you will find"}</h3>
                      <ul className="mt-2 space-y-1.5 text-sm text-muted">
                        {s.see.map((t) => (
                          <li key={t} className="flex gap-2">
                            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-border-2" />
                            {t}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {s.tryIt && (
                    <div className="mt-4 flex gap-2 rounded-lg border border-accent/25 bg-accent-soft px-3 py-2.5 text-sm text-ink">
                      <Sparkles size={16} className="mt-0.5 shrink-0 text-accent" />
                      <span>
                        <span className="font-medium">Try it:</span> {s.tryIt}
                      </span>
                    </div>
                  )}

                  <div className="mt-4 flex flex-wrap gap-2">
                    {s.links.map((l) => (
                      <Link
                        key={l.label}
                        href={withCategory(l.href, category, l.ask)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink transition hover:border-accent/50 hover:bg-accent-soft"
                      >
                        {l.label} <ArrowRight size={12} className="text-accent" />
                      </Link>
                    ))}
                  </div>

                  {next && (
                    <div className="mt-4 text-xs text-muted">
                      Next: <a href={`#${next.id}`} className="font-medium text-accent hover:underline">{next.title}</a>
                    </div>
                  )}
                </section>
              );
            })}
          </div>

          <section className="mt-14 rounded-xl border border-border bg-surface p-5">
            <h2 className="text-sm font-semibold text-ink">Need a hand?</h2>
            <p className="mt-1 text-sm text-muted">
              On any fix you can ask the AgentSq team to step in. Open the Fix list and use the help option on the fix you want handled.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
