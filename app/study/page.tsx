import Link from "next/link";
import {
  ArrowRight,
  Radar,
  FileSearch,
  TrendingUp,
  Wrench,
  Mail,
  CheckCircle2,
} from "lucide-react";
import SiteFooter from "@/components/SiteFooter";

const INCLUDED = [
  {
    icon: Radar,
    title: "The category radar",
    text: "Every session plotted as one dot - five rings from recommended first to never seen, across every vertical your buyers ask about.",
  },
  {
    icon: FileSearch,
    title: "The full session log",
    text: "Every question, phrasing, agent, pick order, and page read - logged line by line, nothing summarized away.",
  },
  {
    icon: TrendingUp,
    title: "Where you go missing",
    text: "The exact questions and categories where you're never named, ranked by how often your buyers ask them.",
  },
  {
    icon: Wrench,
    title: "A prioritized fix list",
    text: "Ranked by the picks each change is likely to move, tied to the specific pages and sessions costing you visibility.",
  },
];

const PROCESS = [
  {
    step: "01",
    title: "We scope your category",
    text: "Send us your brand, your domains, and the vendors you compete with - we build the buyer-question set from there.",
  },
  {
    step: "02",
    title: "We run the sessions",
    text: "A question set built for your category (the Cloudinary sample has 48), each question asked 3 ways to the AI models your buyers use - every session recorded.",
  },
  {
    step: "03",
    title: "You get the report",
    text: "The radar, the full session log, and a ranked fix list - delivered as one report you can hand to whoever owns the pages.",
  },
];

export default function StudyPage() {
  return (
    <main className="min-h-screen bg-bg text-ink">
      <div className="mx-auto max-w-5xl px-6 py-16">
        <div className="mx-auto max-w-2xl text-center">
          <div className="mx-auto mb-4 inline-flex items-center rounded-full border border-accent/30 bg-accent-soft px-3 py-1 text-xs font-medium text-accent">
            For API, cloud and security vendors
          </div>
          <h1 className="text-4xl font-bold tracking-tight text-label md:text-5xl">
            Start with a category study
          </h1>
          <p className="mt-4 text-lg text-muted">
            The questions your category is decided by, asked three ways to the AI models your
            buyers use. You get the radar, the session log, and the fix list.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <a
              href="https://frameworks.social/Contact"
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-medium text-accent-ink transition hover:bg-accent/90"
            >
              <Mail size={15} /> Email us to scope your study
            </a>
            <Link
              href="/overview?category=cloudinary"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-5 py-2.5 text-sm font-medium text-ink transition hover:bg-border/40"
            >
              See a sample report <ArrowRight size={15} />
            </Link>
          </div>
          <p className="mt-3 text-xs text-caption">
            Already a client? <Link href="/signin" className="font-medium text-accent hover:underline">Sign in</Link>
          </p>
        </div>

        <section className="mt-20">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-accent">What's included</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-label md:text-3xl">
              One report, four answers
            </h2>
          </div>
          <div className="mt-10 grid gap-6 md:grid-cols-2">
            {INCLUDED.map(({ icon: Icon, title, text }) => (
              <div key={title} className="rounded-xl border border-border bg-surface p-6">
                <Icon size={18} className="text-accent" />
                <h3 className="mt-3 text-base font-semibold text-label">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-20">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-accent">How it works</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-label md:text-3xl">
              From scope to report
            </h2>
          </div>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {PROCESS.map(({ step, title, text }) => (
              <div key={step} className="rounded-xl border border-border bg-surface p-6">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-accent text-sm font-bold text-accent-ink">
                  {step}
                </div>
                <h3 className="mt-4 text-base font-semibold text-label">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-20 rounded-2xl border border-border bg-surface p-8 text-center md:p-10">
          <CheckCircle2 size={22} className="mx-auto text-accent" />
          <h2 className="mt-4 text-2xl font-semibold tracking-tight text-label md:text-3xl">
            Ready to see where you stand?
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-sm text-muted">
            Tell us your category and the vendors you compete with - we'll come back with a scoped
            study and timeline.
          </p>
          <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <a
              href="https://frameworks.social/Contact"
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-medium text-accent-ink transition hover:bg-accent/90"
            >
              <Mail size={15} /> Contact Frameworks
            </a>
            <Link
              href="/overview?category=cloudinary"
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-border bg-bg px-5 py-2.5 text-sm font-medium text-ink transition hover:bg-border/40"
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
