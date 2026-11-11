// Public, no-login case study walking ONE real fix - Cloudinary's video
// product pages - through the full study -> evidence -> fix -> execution ->
// retest loop. Pulled live from the same tables the dashboard reads, not
// hardcoded copy, so "the actual state of each step" is always current:
// if nothing has happened yet on this fix, the page says so honestly
// rather than fabricating a finished journey. Added to middleware.ts's
// PUBLIC_PAGES since this needs to be reachable without signing in.
import Link from "next/link";
import { ArrowRight, FileSearch, Wrench, GitBranch, FlaskConical } from "lucide-react";
import SiteFooter from "@/components/SiteFooter";
import { getCategory, getFixes } from "@/lib/queries";
import { listFixRetests, listActivationRequests } from "@/lib/supabase";

const FIX_TITLE = "Give the video product pages something to win on";

const ROUTE_LABELS: Record<string, string> = {
  agent: "AgentSq optimization agent drafted a change",
  own_llm: "Handed to their own LLM / knowledge base",
  activation: "AgentSq activation team took it on",
};

const CHANGE_STATE_LABELS: Record<string, string> = {
  none: "No change produced yet",
  draft_returned: "A draft has been returned for review",
  implemented: "The change has been implemented",
};

export default async function CloudinaryVideoCaseStudyPage() {
  const category = "cloudinary";
  const [categoryRow, fixes] = await Promise.all([getCategory(category), getFixes(category)]);
  const fix = fixes.find((f) => f.title === FIX_TITLE) ?? null;
  const [retests, activationRequests] = fix
    ? await Promise.all([listFixRetests(category, fix.title), listActivationRequests(category, fix.title)])
    : [[], []];
  const latestRetest = retests[0] ?? null;
  const brand = categoryRow?.brand ?? "Cloudinary";

  return (
    <main className="min-h-screen bg-bg text-ink">
      <div className="mx-auto max-w-4xl px-6 py-16">
        <div className="mx-auto max-w-2xl text-center">
          <div className="mx-auto mb-4 inline-flex items-center rounded-full border border-accent/30 bg-accent-soft px-3 py-1 text-xs font-medium text-accent">
            One real fix, start to finish
          </div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">How {brand}&apos;s video pages lost to Mux - and what happens next</h1>
          <p className="mt-4 text-base text-muted">
            This is a live view of one fix in {brand}&apos;s Agent Squared dashboard, not a mockup - every number and status below reflects
            what&apos;s actually true right now.
          </p>
        </div>

        {!fix ? (
          <p className="mt-16 text-center text-sm text-muted">This sample fix isn&apos;t available right now - check back soon.</p>
        ) : (
          <div className="mt-14 space-y-8">
            <section className="rounded-xl border border-border bg-surface p-6 shadow-sm">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-accent">
                <FileSearch className="h-4 w-4" /> 1. Study
              </div>
              <p className="mt-2 text-sm leading-relaxed text-ink">{fix.why}</p>
            </section>

            <section className="rounded-xl border border-border bg-surface p-6 shadow-sm">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-accent">
                <GitBranch className="h-4 w-4" /> 2. Evidence - sources an agent actually read
              </div>
              <ul className="mt-3 space-y-2">
                {fix.model_urls.map((u, i) => (
                  <li key={i} className="text-sm">
                    <span className="break-all text-ink">{u.url}</span>
                    {u.note && <span className="ml-1.5 text-muted">— {u.note}</span>}
                  </li>
                ))}
              </ul>
            </section>

            <section className="rounded-xl border border-border bg-surface p-6 shadow-sm">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-accent">
                <Wrench className="h-4 w-4" /> 3. The fix
              </div>
              <p className="mt-2 text-sm leading-relaxed text-ink">{fix.action}</p>
              {fix.uplift_estimate && <p className="mt-2 text-xs text-muted">{fix.uplift_estimate}</p>}
            </section>

            <section className="rounded-xl border border-border bg-surface p-6 shadow-sm">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-accent">
                <ArrowRight className="h-4 w-4" /> 4. Execution route
              </div>
              <p className="mt-2 text-sm text-ink">
                Status: <span className="font-medium">{fix.status.replace("_", " ")}</span>
              </p>
              <p className="mt-1 text-sm text-ink">
                {fix.execution_route ? ROUTE_LABELS[fix.execution_route] : "Not chosen yet"}
                {fix.change_state !== "none" && ` - ${CHANGE_STATE_LABELS[fix.change_state]}`}
              </p>
              {activationRequests.length > 0 && (
                <p className="mt-1 text-xs text-muted">
                  Activation ticket #{activationRequests[0].id}: {activationRequests[0].status.replace("_", " ")}
                </p>
              )}
            </section>

            <section className="rounded-xl border border-border bg-surface p-6 shadow-sm">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-accent">
                <FlaskConical className="h-4 w-4" /> 5. Retest
              </div>
              {!latestRetest ? (
                <p className="mt-2 text-sm text-muted">
                  No retest has been run yet - a status of Done is never treated as proof of improved visibility on its own; this fix needs a
                  real before/after comparison first.
                </p>
              ) : (
                <div className="mt-2 text-sm text-ink">
                  <p>
                    Baseline: {latestRetest.baseline_brand_seen_pct !== null ? `${latestRetest.baseline_brand_seen_pct.toFixed(1)}% seen` : "—"}
                  </p>
                  <p>
                    Retest: {latestRetest.retest_brand_seen_pct !== null ? `${latestRetest.retest_brand_seen_pct.toFixed(1)}% seen` : "pending"}
                  </p>
                  <p className="mt-1 font-medium">
                    Result: {latestRetest.result === "pending" ? "Waiting for the next run" : latestRetest.result.replace("_", " ")}
                  </p>
                </div>
              )}
            </section>

            <div className="text-center">
              <Link
                href={`/overview?category=${category}`}
                className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-sm font-medium text-accent-ink transition hover:bg-accent/90"
              >
                See {brand}&apos;s full dashboard <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        )}
      </div>
      <SiteFooter />
    </main>
  );
}
