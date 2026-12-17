import Link from "next/link";
import { ArrowRight, FileSearch, ListChecks, ScanSearch, Sparkles } from "lucide-react";

const HOW_IT_WORKS = [
  {
    step: "01",
    icon: Sparkles,
    title: "Define a category",
    text: "Set your brand, your competitors, and the real buyer questions people ask when researching a purchase.",
  },
  {
    step: "02",
    icon: ScanSearch,
    title: "Replay through coding agents",
    text: "Each question runs through a coding agent in plan mode, exactly as a developer researching a real build would ask it.",
  },
  {
    step: "03",
    icon: FileSearch,
    title: "Capture every source & decision",
    text: "Every search query, every page opened, and every vendor considered is logged in order - not just the final choice.",
  },
  {
    step: "04",
    icon: ListChecks,
    title: "See visibility, not guesses",
    text: "Dashboards turn hundreds of sessions into a clear picture of who wins, why, and what to fix first.",
  },
];

// Preserved copy of the original marketing homepage (was at "/") - the
// dashboard is now the default landing page, and the top marketing nav is
// hidden, but this content is kept reachable at /home in case it's needed
// again later.
export default function MarketingHomePage() {
  return (
    <main className="min-h-screen bg-bg text-ink">
      <div className="relative overflow-hidden">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-32 left-1/2 h-96 w-[64rem] -translate-x-1/2 rounded-full bg-accent/10 blur-3xl"
        />
        <div className="relative mx-auto max-w-6xl px-6 pb-8 pt-16 text-center">
          <div className="mx-auto mb-5 inline-flex items-center rounded-full border border-accent/30 bg-accent-soft px-3 py-1 text-xs font-medium text-accent">
            AI coding agent visibility
          </div>
          <h1 className="mx-auto max-w-3xl text-4xl font-bold tracking-tight text-ink md:text-6xl">
            See what AI coding agents install - and why
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-muted">
            When a developer asks a coding agent what to use, something already decided the choice.
            GEO Radarr measures that decision: every source read, every vendor considered, and every
            gap you can close.
          </p>

          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link
              href="/signin"
              className="inline-flex items-center justify-center rounded-lg bg-accent px-5 py-2.5 text-sm font-medium text-accent-ink transition hover:bg-accent/90"
            >
              Get started
            </Link>
            <Link
              href="/features"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-5 py-2.5 text-sm font-medium text-ink transition hover:bg-border/40"
            >
              See all features <ArrowRight size={15} />
            </Link>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-6xl px-6 pb-16">
        <section className="mt-8">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-accent">How it works</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink md:text-3xl">
              A repeatable methodology, not a one-off survey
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
                <h3 className="mt-4 text-base font-semibold text-ink">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-16 flex flex-col items-center justify-between gap-6 rounded-2xl border border-border bg-surface p-8 text-center md:flex-row md:text-left">
          <div>
            <h2 className="text-xl font-semibold text-ink">Want the full picture?</h2>
            <p className="mt-1 text-sm text-muted">
              Explore every capability - from source tracking to the prioritized fix list.
            </p>
          </div>
          <Link
            href="/features"
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-medium text-accent-ink transition hover:bg-accent/90"
          >
            View features <ArrowRight size={16} />
          </Link>
        </section>
      </div>
    </main>
  );
}
