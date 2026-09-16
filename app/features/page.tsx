import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  BrainCircuit,
  Search,
  ShieldCheck,
  Layers,
  History,
  Swords,
  Wrench,
} from "lucide-react";

const FEATURES = [
  {
    icon: BarChart3,
    title: "Visibility scoring",
    text: "See exactly how often your brand is the first recommendation versus just mentioned in passing, across every question and phrasing tracked.",
  },
  {
    icon: Swords,
    title: "Competitor benchmarking",
    text: "Rank every vendor named by an agent side by side, with share-of-voice and win-rate broken out per vertical.",
  },
  {
    icon: Search,
    title: "Source & citation tracking",
    text: "Every search query and page an agent opened is logged in order, so you know precisely which references shaped the final recommendation.",
  },
  {
    icon: Layers,
    title: "Vertical segmentation",
    text: "Split results by use case or audience segment to see where you're winning outright and where a competitor consistently edges you out.",
  },
  {
    icon: Wrench,
    title: "Prioritized fix list",
    text: "A ranked action list tied to the specific pages and sessions costing you visibility, with an estimate of the upside for each fix.",
  },
  {
    icon: BrainCircuit,
    title: "Multi-agent ready",
    text: "Built to compare results across coding agents as more runners come online, so you can see if different agents recommend different vendors.",
  },
  {
    icon: History,
    title: "Full session replay",
    text: "Open any individual session to read the exact prompt, plan, vendor list, and source timeline the agent produced.",
  },
  {
    icon: ShieldCheck,
    title: "Multi-category tracking",
    text: "Run the same methodology across as many product categories as you need, each with its own brand, competitors, and buyer questions.",
  },
];

export default function FeaturesPage() {
  return (
    <main className="min-h-screen bg-bg text-ink">
      <div className="mx-auto max-w-6xl px-6 py-16">
        <div className="max-w-2xl">
          <div className="mb-4 inline-flex items-center rounded-full border border-accent/30 bg-accent-soft px-3 py-1 text-xs font-medium text-accent">
            Platform capabilities
          </div>
          <h1 className="text-4xl font-bold tracking-tight text-ink md:text-5xl">
            Everything you need to track AI visibility
          </h1>
          <p className="mt-4 text-lg text-muted">
            One methodology, applied consistently across every category you track - from raw session
            transcripts down to a prioritized list of what to fix first.
          </p>
        </div>

        <section className="mt-12 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <div
              key={title}
              className="rounded-xl border border-border bg-surface p-6 transition-colors hover:border-accent/30"
            >
              <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-lg bg-accent-soft text-accent">
                <Icon size={20} />
              </div>
              <h2 className="text-base font-semibold text-ink">{title}</h2>
              <p className="mt-2 text-sm leading-6 text-muted">{text}</p>
            </div>
          ))}
        </section>

        <section className="mt-14 flex flex-col items-center justify-between gap-6 rounded-2xl border border-border bg-surface p-8 text-center md:flex-row md:text-left">
          <div>
            <h2 className="text-xl font-semibold text-ink">Ready to see where you stand?</h2>
            <p className="mt-1 text-sm text-muted">Open a live dashboard to explore a category already in track.</p>
          </div>
          <Link
            href="/overview?category=cloudinary"
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-medium text-accent-ink transition hover:bg-accent/90"
          >
            Open dashboard <ArrowRight size={16} />
          </Link>
        </section>
      </div>
    </main>
  );
}
