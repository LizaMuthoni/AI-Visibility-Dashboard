import { DEFAULT_CATEGORY } from "@/lib/defaultCategory";
import PageHeader from "@/components/PageHeader";
import ThemeToggle from "@/components/ThemeToggle";
import { LearnSections, type DocSection } from "@/components/LearnLayout";
import { getCategory } from "@/lib/queries";
import { getSession } from "@/lib/auth/session";
import { featuresFor } from "@/lib/clientFeaturesServer";
import Link from "next/link";
import { menuFor } from "@/lib/navMenu";
import type { FeatureSet } from "@/lib/clientFeatures";

function buildSections(brand: string, features: FeatureSet): DocSection[] {
  const { ai_models: aiModels, experiments, sandbox } = features;
  return [
    {
      id: "what-is-agentsq",
      title: "What AgentSq measures",
      lead: "Whether coding agents install your brand when a developer asks them to build something, and why or why not.",
      paragraphs: [
        `When a developer asks a coding agent to build something, the agent chooses what to install. AgentSq shows the decisions coding agents make on their own: what they install, what they consider and every page they read on the way. It then turns the gaps into a ranked list of fixes for ${brand}.`,
        "The product follows one loop: ask, record, diagnose, fix, retest. Every page in the sidebar belongs to one step of that loop.",
      ],
      seeHeading: "The loop",
      see: [
        "Ask: real developer prompts, each phrased three ways, to real coding agents.",
        "Record: what each agent installed and considered, in what order, and every page it opened.",
        "Diagnose: who wins instead of you, what they read, and where you are missing.",
        "Fix: a ranked list of changes, each with evidence from the sessions.",
        "Retest: run the same prompts again to see whether the result moved.",
      ],
      links: [{ label: "Open the Overview", href: "/overview" }],
    },
    {
      id: "overview",
      title: "Start with the Overview",
      lead: "One page that tells you where you lose, why, and what to do first.",
      paragraphs: [
        "The Overview opens with a short briefing written from your data: a one-line verdict on how often another product is installed, the scenarios where you lose, and the three fixes to start with. Right after it come the use cases we tested, each with the developer prompt. Below it, the scoreboard shows how often you were installed, considered, or not considered at all.",
        "The diagnosis section explains why you were not installed: who was installed instead, what type of pages the agent read in those builds, and whether it ever opened your own site. Each lost question links straight to the session so you can read the agent's reasoning.",
      ],
      seeHeading: "What you will find",
      see: [
        "The briefing: verdict, where you lose, the first three fixes, and where you are still ahead.",
        "The scoreboard: installed, considered, not considered, split by coding agent.",
        "The diagnosis: who wins instead of you, what agents read, which prompts you lost.",
        "The top five fixes inline, with a link to the full fix list.",
        "Visibility detail: the full ranking, scenario by scenario, and the pages read.",
      ],
      tryIt: "Read the briefing, then open the diagnosis and click one lost question.",
      links: [
        { label: "Open the Overview", href: "/overview" },
        { label: "Ask: why are we not installed?", href: "/context-manager", ask: `Why are coding agents not installing ${brand}, and what should we fix first?` },
      ],
    },
    {
      id: "key-concepts",
      title: "Understand the numbers",
      lead: "Three outcomes, and why small samples need care.",
      paragraphs: [
        "Every build lands in one of three outcomes. Installed means the agent, choosing the products for a build itself, chose you to install. Considered means you appeared, but another vendor was installed. Not considered means the answer never mentions you.",
        "Installed is the agent's own decision, with no person in the loop. AgentSq runs agents in plan mode, so the agent decides what it would install and how, but does not run the install. The Overview shows how many plans included a concrete install snippet.",
        "Percentages depend on how many builds sit behind them. With only a handful of builds, one build moves a figure a lot. The Overview flags small samples and the per-agent table shows how many builds each row has.",
      ],
      seeHeading: "Terms",
      see: [
        "Session: one question, asked one way, to one agent. It holds the result, the vendors considered and every page read.",
        "Installed: the product the agent chose to install, in position one of its plan.",
        "Considered: the brand appears in the build, but the agent installs something else.",
        "Share of voice: your share of all installs.",
        "Fix: a specific change, with evidence, that should move you up.",
        "Retest: run the same prompts again after a change.",
      ],
      links: [{ label: "See the scoreboard", href: "/overview#scoreboard" }],
    },
    aiModels
      ? {
          id: "agents-and-models",
          title: "Coding agents and AI models",
          lead: "Two groups of results, kept separate on purpose.",
          paragraphs: [
            "Coding agents are the real products developers use, such as Claude Code, Codex, Gemini CLI and Cursor, each run through its own tooling. AI models are language models prompted to behave like a coding assistant. The first group tells you what developers actually get; the second shows how the underlying models think.",
            "If your account includes both groups, use the switch at the top of the sidebar to change between them. Every page follows it. The Coding agents and AI models pages show each agent or model on its own.",
          ],
          links: [
            { label: "Open Coding agents", href: "/coding-agents" },
            { label: "Open AI models", href: "/models" },
          ],
        }
      : {
          id: "agents-and-models",
          title: "Coding agents",
          lead: "The coding agents developers build with, each with its own results.",
          paragraphs: [
            "Coding agents are the real products developers use, such as Claude Code, Codex, Gemini CLI and Cursor, each run through its own tooling. The Coding agents page shows each one on its own.",
          ],
          links: [{ label: "Open Coding agents", href: "/coding-agents" }],
        },
    {
      id: "competitors",
      title: "Competitors: who is installed instead",
      lead: "The vendors that win the builds you lose.",
      paragraphs: [
        `Open a competitor to see which prompts they win, how often agents install them, and the pages that led agents to them. Comparing a winner's profile with ${brand}'s shows what the agent had to go on.`,
      ],
      seeHeading: "What you will find",
      see: [
        "A ranking of every tracked vendor by how often it is installed.",
        "Per competitor: wins by scenario, sources that mention them, and sessions to read.",
        "Roles: your brand, competitors, do-it-yourself options and platforms that agents mention.",
      ],
      tryIt: "Open the top competitor and compare the sources agents read for them with yours.",
      links: [
        { label: "Open Competitors", href: "/competitors" },
        { label: "Ask: who beats us and where?", href: "/context-manager", ask: "Which prompts are we losing, and to whom?" },
      ],
    },
    {
      id: "sources-and-pages",
      title: "Sources and Pages: what agents read",
      lead: "The sites and exact pages behind each install.",
      paragraphs: [
        "Sources groups the sites agents opened by type: your own site, rival sites, docs, code hosts, package registries, community sites, comparison articles and more. A source you are missing from is a place where an agent can learn about a rival and not about you.",
        "Pages goes one level down to the exact URLs fetched most often and what the agent installed after reading them. The relevant fixes for each page sit beside it.",
      ],
      seeHeading: "What you will find",
      see: [
        "Share of sessions in which each site was opened.",
        "A type tag on every site, so you can see where agents look first.",
        "The pages that most often precede installing a rival.",
      ],
      tryIt: "Open Sources and look at the rival sites to see where competitors are being read.",
      links: [
        { label: "Open Sources", href: "/sources" },
        { label: "Open Pages", href: "/pages" },
        { label: "Ask: what do agents read before they install a rival?", href: "/context-manager", ask: "What pages did agents read before they installed a competitor?" },
      ],
    },
    {
      id: "prompts-and-sessions",
      title: "Prompts and Sessions: the evidence",
      lead: "Every prompt we ran and every result we got.",
      paragraphs: [
        "Prompts lists every developer prompt in its three phrasings and shows who won each one. Sessions lists each individual agent run. Open one to read the plan, the vendors considered in order, the searches the agent made and the pages it opened.",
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
        "Work them top down. You can mark a fix open, in progress or done, record where it shipped, and choose how it gets done: hand it to a coding agent, run it in your own LLM with the AgentSq Plugin, or ask the AgentSq team to help.",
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
      id: "after-a-fix",
      title: "When a fix is done: retest, then find the next one",
      lead: "Shipping a change is not the finish line. The retest tells you whether it worked.",
      paragraphs: [
        "Mark the fix done and record where it shipped. Then start a retest on that fix. AgentSq re-runs only the prompts the fix affects and compares the new builds with the ones from before the change. The result is improved, no change or regressed.",
        "Allow time between shipping and retesting. Agents read the live web, so a new page or listing has to be published and findable before it can change a build.",
        `New fixes come from fresh evidence. When new results arrive, the Overview and the fix list update, and the top of the list moves. You can also ask the Context Manager what changed, look at which competitors gained ground${experiments ? ", and use Experiments to test a docs rewrite before you publish it" : ""}.`,
      ],
      seeHeading: "What to do with each result",
      see: [
        "Improved: keep the change and move to the next fix on the list.",
        "No change: check the page is live and linked, read a session where it still lost, and try a different route for the same fix.",
        "Regressed: roll the change back and read the sessions to see what the agent made of it.",
        "Nothing left in the top five: ask the Context Manager for the next gaps, or look for scenarios where you are still considered behind a rival.",
      ],
      tryIt: "Open a fix you have finished and start its retest.",
      links: [
        { label: "Open the Fix list", href: "/fixes" },
        { label: "Ask: what should we fix next?", href: "/context-manager", ask: "We have completed our top fixes. What should we fix next?" },
        ...(experiments ? [{ label: "Open Experiments", href: "/experiments" }] : []),
      ],
    },
    {
      id: "context-manager",
      title: "Context Manager: what agents install, stack by stack",
      lead: "Whether coding agents install you for teams on AWS, Azure, Windows or Macs, and a chat that answers from your sessions.",
      paragraphs: [
        "Stack profiles, the first tab, runs your developer prompts inside common company setups: the cloud, the devices and the tools already in use. The agent chooses the products for the build itself, with no person in the loop. Installed shows how often it chose you; Considered shows how often it mentioned you but installed something else. Compare each tech stack, or group them by cloud or by devices, against runs with no setup.",
        "Ask the data, the second tab, reads the sessions, mentions and sources behind your numbers and answers questions about them. It cites the sessions it used, so you can open the evidence. The answer follows the group you have selected.",
        "Its empty state shows a visibility radar. Click any vendor on it to ask about them. Each button below sends a ready-made question.",
      ],
      seeHeading: "Good first questions",
      see: [
        "Which vendor do coding agents install, and where do we rank?",
        "What sources do agents cite most often when answering?",
        "What are the top fixes to improve our visibility?",
      ],
      links: [
        { label: "Which vendor is installed?", href: "/context-manager", ask: "Which vendor do coding agents install, and where do we rank?" },
        { label: "What do agents cite?", href: "/context-manager", ask: "What sources do agents cite most often when answering?" },
        { label: "What are the top fixes?", href: "/context-manager", ask: "What are the top fixes to improve our visibility?" },
      ],
    },
    {
      id: "sandbox-and-plugin",
      title: sandbox ? "AgentSq Sandbox and Plugin" : "AgentSq Plugin",
      lead: sandbox ? "Try the prompts yourself, and bring AgentSq into your own tools." : "Bring AgentSq into your own tools.",
      paragraphs: [
        ...(sandbox
          ? ["The Sandbox gives you this category's developer prompts to paste into your own Claude, ChatGPT or another LLM, so you can compare what you get with what AgentSq recorded."]
          : []),
        "The Plugin brings AgentSq into your own ChatGPT or Claude, so you can ask about your data and work on fixes where you already work.",
        "You can also reach them from the Coding agents page.",
      ],
      links: [
        ...(sandbox ? [{ label: "Open the Sandbox", href: "/agentsq-sandbox" }] : []),
        { label: "Open the Plugin guide", href: "/agentsq-plugin" },
      ],
    },
    ...(experiments
      ? [
          {
            id: "experiments",
            title: "Experiments: test a change",
            lead: "Check that a change moves the result before you roll it out.",
            paragraphs: [
              "Experiments test versions of your docs and quick-starts with coding agents. Each version gets the same tasks and the same search results, and only the docs differ, so any change in the outcome comes from the docs.",
              "Use this to compare a rewrite with what you have now before you publish it.",
            ],
            links: [{ label: "Open Experiments", href: "/experiments" }],
          },
        ]
      : []),
    {
      id: "routine",
      title: "Putting it together: a working routine",
      lead: "A simple loop to run each time new results arrive.",
      paragraphs: [
        "Read the briefing on the Overview. Open the diagnosis and one lost session. Take the top fix from the list and carry it out. Record where it shipped. When the next results arrive, retest it, and move on to the next fix.",
        "If you are ever unsure what to do next, ask the Context Manager. It is built for exactly that.",
      ],
      links: [
        { label: "Start at the Overview", href: "/overview" },
        { label: "Open the Context Manager", href: "/context-manager" },
      ],
    },
  ];
}

export default async function GetStartedPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const { category = DEFAULT_CATEGORY } = await searchParams;
  const categoryRow = await getCategory(category);
  const brand = categoryRow?.brand ?? "your brand";
  const session = await getSession();
  const features = await featuresFor(session);
  const menu = menuFor(session?.role === "client", features);

  return (
    <div className="p-8">
      <PageHeader title="Get started" meta={`A guide to AgentSq for ${brand}, from the Overview to the fix list${features.experiments ? " and experiments" : ""}.`} right={<ThemeToggle />} />
      <section id="menu" className="mb-8 rounded-lg border border-border bg-surface p-4">
        <h2 className="text-sm font-semibold text-ink">What&apos;s in your menu</h2>
        {/* Faint lines between rows so each page lines up with its explanation. */}
        <dl className="mt-3 divide-y divide-border text-sm">
          {menu.map((item) => (
            <div key={item.href} className="grid gap-x-6 gap-y-0.5 rounded-sm px-2 py-2 hover:bg-bg sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
              <dt>
                <Link href={`${item.href}?category=${category}`} className="font-medium text-accent hover:underline">
                  {item.shownLabel}
                </Link>
              </dt>
              <dd className="text-muted">{item.description}</dd>
            </div>
          ))}
        </dl>
      </section>
      <LearnSections sections={buildSections(brand, features)} category={category} collapsed />
    </div>
  );
}
