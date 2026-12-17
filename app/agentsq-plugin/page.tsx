import { DEFAULT_CATEGORY } from "@/lib/defaultCategory";
import PageHeader from "@/components/PageHeader";
import EmptyState, { NO_STUDY_YET_MESSAGE, NO_STUDY_ACTION } from "@/components/EmptyState";
import ThemeToggle from "@/components/ThemeToggle";
import AgentSqPluginPanel from "@/components/AgentSqPluginPanel";
import { LearnSections, type DocSection } from "@/components/LearnLayout";
import { getCategory } from "@/lib/queries";

export default async function AgentSqPluginPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; returnTo?: string; fixTitle?: string; fixId?: string }>;
}) {
  const { category = DEFAULT_CATEGORY, returnTo: rawReturnTo, fixTitle } = await searchParams;
  // Same-origin paths only, so the "back" link can't point off-site.
  const returnTo = rawReturnTo && /^\/(?![/\\])/.test(rawReturnTo) ? rawReturnTo : undefined;
  const categoryRow = await getCategory(category);

  if (!categoryRow) {
    return (
      <div className="p-8">
        <PageHeader title="AgentSq Plugin" meta="Bring AgentSq into your own ChatGPT or Claude." right={<ThemeToggle />} />
        <EmptyState title="No data yet" message={NO_STUDY_YET_MESSAGE} action={NO_STUDY_ACTION} />
      </div>
    );
  }

  const brand = categoryRow.brand;
  const sections: DocSection[] = [
    {
      id: "what-it-is",
      title: "What the AgentSq Plugin does",
      lead: `It lets your own Claude or ChatGPT read ${brand}'s AgentSq data and answer questions about it.`,
      paragraphs: [
        "Instead of opening AgentSq, you ask in the assistant you already use. The assistant calls AgentSq for the numbers, the sessions and the fixes, and answers from them.",
        `The connection is limited to ${brand}. Your assistant cannot see any other category.`,
      ],
      seeHeading: "What you can do with it",
      see: [
        "Ask how often coding agents install you, and who beats you.",
        "Pull the top fixes into the assistant and work on them there.",
        "Ask for the pages agents read in the sessions you lost.",
        "Draft the change for a fix with the evidence in front of the assistant.",
      ],
      tryIt: "After you connect, ask: Use the AgentSq tools to check our visibility overview.",
    },
    {
      id: "set-up",
      title: "Set it up in three steps",
      lead: "Generate a token, add it to your assistant, then check it works.",
      paragraphs: [
        "Step 1 creates a connection token for this category. Step 2 adds AgentSq as a custom connector in Claude Desktop, Claude.ai or ChatGPT. Step 3 confirms it works: the status turns to Connected on its own after your assistant's first call.",
      ],
      seeHeading: "Before you start",
      see: [
        "A Claude or ChatGPT account where you can add a custom connector.",
        "On a Team or Enterprise plan, an Owner may need to add the connector for everyone.",
      ],
      extra: <AgentSqPluginPanel category={category} brand={brand} returnTo={returnTo} fixTitle={fixTitle} />,
      // Arriving from a fix to connect: the setup panel is what they came for.
      open: Boolean(returnTo),
    },
    {
      id: "ask",
      title: "What to ask once it is connected",
      lead: "Questions that work well, in the order most people ask them.",
      paragraphs: [
        "Name AgentSq in your question so the assistant uses it. Start with the overview, then ask about a scenario you are losing, then ask for the fix.",
      ],
      seeHeading: "Good first questions",
      see: [
        "Use the AgentSq tools to check our visibility overview.",
        "Which scenarios are we losing, and to whom?",
        "What are our top fixes, and what evidence supports each one?",
        "Draft the change for our first fix.",
      ],
      links: [
        { label: "Or ask inside AgentSq", href: "/context-manager", ask: "What are the top fixes to improve our visibility?" },
        { label: "Open the Fix list", href: "/fixes" },
      ],
    },
    {
      id: "from-a-fix",
      title: "Using it from a fix",
      lead: "A fix can send you here and bring you straight back.",
      paragraphs: [
        "On a fix, choosing to connect your assistant opens this page with that fix remembered. Once you are connected, a Back button returns you to the same fix so you can ask your assistant about it directly.",
      ],
      links: [{ label: "Open the Fix list", href: "/fixes" }],
    },
    {
      id: "control",
      title: "Safety and control",
      lead: "You can see what your assistant asked for, and turn it off at any time.",
      paragraphs: [
        "The token is scoped to this category and can be revoked at any time from the setup panel above. Recent activity lists what your assistant asked for, as a short preview only, and clears after 30 days.",
        "The token is built into the connector address so Claude and ChatGPT can use it without a sign-in step. A token in an address can end up in browser history or logs, so treat it like a password and generate a new one if you think it has been shared.",
      ],
    },
    {
      id: "troubleshooting",
      title: "If something does not work",
      lead: "The most common problems and what to do about them.",
      paragraphs: [
        "If Claude says it could not register with the sign-in service, your account does not have the headers option yet. Use the address with the token built in, and leave any OAuth Client ID field blank.",
        "If the status stays on Waiting for first connection, ask your assistant a question that names AgentSq. The status updates a few seconds after its first call, and you do not need to refresh the page.",
        "On a Team or Enterprise plan, each person must open Connectors in their own settings and connect after an Owner adds it.",
      ],
    },
  ];

  return (
    <div className="p-8">
      <PageHeader title="AgentSq Plugin" meta="Bring AgentSq into your own ChatGPT or Claude." right={<ThemeToggle />} />
      <LearnSections sections={sections} category={category} collapsed />
    </div>
  );
}
