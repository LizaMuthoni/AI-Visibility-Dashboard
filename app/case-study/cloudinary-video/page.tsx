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
import { listFixRetests, listActivationRequests, listRouteAttempts, type FixRouteAttempt } from "@/lib/supabase";
import { checkRetest } from "@/lib/retestSafeguards";
import { CHANGE_STATE_LABELS as STAGE_LABELS } from "@/lib/fixWorkflow";

const FIX_TITLE = "Give the video product pages something to win on";

const ROUTE_LABELS: Record<string, string> = {
  agent: "AgentSq optimization agent drafted a change",
  own_llm: "Handed to their own LLM / knowledge base",
  activation: "AgentSq activation team took it on",
};

const CHANGE_STATE_LABELS: Record<string, string> = {
  none: "No change produced yet",
  handoff_sent: "The handoff has been sent",
  draft_returned: "A draft has been returned for review",
  implemented: "The change has been implemented",
};

function isSampleAttempt(a: FixRouteAttempt): boolean {
  return a.output_json.includes('"sample":true');
}

// Retest values are 0-1 fractions.
function pctSeen(v: number | null): string | null {
  return v === null ? null : `${(v * 100).toFixed(1)}%`;
}

export default async function CloudinaryVideoCaseStudyPage() {
  const category = "cloudinary";
  const [categoryRow, fixes] = await Promise.all([getCategory(category), getFixes(category)]);
  const fix = fixes.find((f) => f.title === FIX_TITLE) ?? null;
  const [retests, activationRequests] = fix
    ? await Promise.all([listFixRetests(category, fix.title), listActivationRequests(category, fix.title)])
    : [[], []];
  const latestRetest = retests[0] ?? null;
  // IMP-06: a retest that compared the data with itself isn't shown as a result.
  const retestCheck = latestRetest ? checkRetest(latestRetest) : null;
  const shortDate = (value: string | null) => (value ? ` (${new Date(value).toLocaleDateString()})` : "");
  const attempts = fix ? await listRouteAttempts(category, fix.title).catch(() => [] as FixRouteAttempt[]) : [];
  const hasSample = attempts.some(isSampleAttempt);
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
            This is a live view of one fix in {brand}&apos;s AgentSq dashboard. Every status below is read from the same records the
            dashboard uses.
          </p>
          {hasSample && (
            <p className="mt-3 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-ink">
              Sample walkthrough: the route, draft approval and implementation steps below were recorded to demonstrate the workflow. No change
              was made to {brand}&apos;s real site. The study evidence and the retest comparison are real.
            </p>
          )}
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
              {attempts.length > 0 && (
                <ul className="mt-3 space-y-1.5 border-t border-border pt-3">
                  {attempts.map((a) => (
                    <li key={a.id} className="text-xs text-ink">
                      <span className="font-medium">{ROUTE_LABELS[a.route]}</span>
                      <span className="text-muted">
                        {" - "}
                        {a.status === "superseded" ? "switched away from" : (STAGE_LABELS[a.status as keyof typeof STAGE_LABELS] ?? "started")}
                        {isSampleAttempt(a) ? " (sample)" : ""}
                        {" · "}started {new Date(a.started_at).toLocaleDateString()}
                      </span>
                    </li>
                  ))}
                </ul>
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
                    Baseline: {pctSeen(latestRetest.baseline_brand_seen_pct) ? `${pctSeen(latestRetest.baseline_brand_seen_pct)} mentioned` : "—"}
                    {shortDate(latestRetest.baseline_computed_at)}
                  </p>
                  <p>
                    Retest: {pctSeen(latestRetest.retest_brand_seen_pct) ? `${pctSeen(latestRetest.retest_brand_seen_pct)} mentioned` : "pending"}
                    {shortDate(latestRetest.retest_computed_at)}
                  </p>
                  <p className="mt-1 font-medium">
                    Result:{" "}
                    {latestRetest.result === "pending" || !retestCheck?.reportable ? "Waiting for the next run" : latestRetest.result.replace("_", " ")}
                  </p>
                  {retestCheck && retestCheck.problems.length + retestCheck.warnings.length > 0 && (
                    <p className="mt-1 text-xs text-muted">{[...retestCheck.problems, ...retestCheck.warnings].join(" ")}</p>
                  )}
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
