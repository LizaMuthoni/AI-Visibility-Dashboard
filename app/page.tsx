import Link from "next/link";
import { ArrowRight, FileSearch, ListChecks, ScanSearch, Sparkles } from "lucide-react";
import VisibilityRadar from "@/components/VisibilityRadar";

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

// Condensed version of https://agent-squared-website.georadarr.workers.dev/ -
// the full marketing site; this is the short-form landing page for the app.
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
            Closer to the centre = named more often · bigger dot = picked first more often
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

        <section className="mt-16 flex flex-col items-center justify-between gap-6 rounded-2xl border border-border bg-surface p-8 text-center md:flex-row md:text-left">
          <div>
            <h2 className="text-xl font-semibold text-label">Want the full picture?</h2>
            <p className="mt-1 text-sm text-muted">
              Explore the live dashboard - visibility, sources, and a prioritized fix list.
            </p>
          </div>
          <Link
            href="/overview?category=cloudinary"
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-medium text-accent-ink transition hover:bg-accent/90"
          >
            Open the dashboard <ArrowRight size={16} />
          </Link>
        </section>
      </div>
    </main>
  );
}
