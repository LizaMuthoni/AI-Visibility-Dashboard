import { DEFAULT_CATEGORY } from "@/lib/defaultCategory";
import Link from "next/link";
import { ArrowLeft, Search, Check, CircleDot, Sparkles } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import TagChip from "@/components/TagChip";
import RankBadge from "@/components/RankBadge";
import { getSessionDetail, SessionDetail } from "@/lib/queries";
import { getSession } from "@/lib/auth/session";
import { PUBLIC_SAMPLE_CATEGORY } from "@/lib/publicSample";
import { getAgentInfo, getRunnerLabel } from "@/lib/agents";
import { fmtDate } from "@/lib/format";

const FRAMING_STYLE: Record<string, string> = {
  recommended: "bg-positive/15 text-positive border-positive/30",
  alternative: "bg-warning/20 text-warning-ink border-warning/40",
  mentioned: "bg-bg text-muted border-border",
  negative: "bg-accent/10 text-accent border-accent/30",
};

/** Answers the client feedback "what was this test, how does it differ from
 *  the others, what was the outcome" in plain language, instead of leaving
 *  phrasing/question IDs unexplained. Someone new to the platform should be
 *  able to open any test and understand it without further explanation. */
function AboutThisTest({ session }: { session: SessionDetail }) {
  const agentInfo = getAgentInfo(session.agent);
  const runnerLabel = getRunnerLabel(session.runner);
  const brandMention = session.mentions.find((m) => m.is_brand);
  const winnerMention = session.mentions.find((m) => m.position === 1);
  const rivals = session.mentions.filter((m) => m !== winnerMention && !m.is_brand).slice(0, 5);

  let outcome: string;
  if (!winnerMention) {
    outcome = "No vendor was clearly installed in this session.";
  } else if (brandMention && brandMention.position === 1) {
    outcome = `Your brand (${brandMention.raw_name}) was installed.`;
  } else if (brandMention) {
    outcome = `${winnerMention.raw_name} was installed; your brand (${brandMention.raw_name}) was considered at #${brandMention.position}.`;
  } else {
    outcome = `${winnerMention.raw_name} was installed; your brand was not considered in this session.`;
  }

  return (
    <section className="mb-6 rounded-lg border border-border bg-surface p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">About this test</h2>
        <span
          className="flex items-center gap-1 rounded-full border border-border bg-bg px-2 py-0.5 text-[10px] font-medium text-muted"
          title="Every test starts a brand-new session with no memory of any other test - nothing it saw before could bias this answer."
        >
          <Sparkles className="h-3 w-3 text-accent" /> Clean session - no memory from other tests
        </span>
      </div>
      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div>
          <dt className="text-[11px] font-medium uppercase tracking-wide text-muted">What it was</dt>
          <dd className="mt-1 space-y-1 text-sm text-ink">
            <p>
              Coding agent: <span className="font-medium">{agentInfo.label}</span>
              {agentInfo.vendor ? ` (${agentInfo.vendor})` : ""}
            </p>
            <p className="text-xs text-muted">
              Model: <span className="font-mono">{session.model}</span> · Run via {runnerLabel}
            </p>
            <p>
              Use case: {session.vertical} developer prompt
              {session.question_intent ? ` - ${session.question_intent}` : ""}, phrased as variant{" "}
              {session.phrasing_id.toUpperCase()}.
            </p>
          </dd>
        </div>
        <div>
          <dt className="text-[11px] font-medium uppercase tracking-wide text-muted">How it differs</dt>
          <dd className="mt-1 text-sm text-ink">
            {session.siblings.length === 0 ? (
              "This is the only recorded run of this exact question so far."
            ) : (
              <>
                Same question, run {session.siblings.length} other way
                {session.siblings.length === 1 ? "" : "s"} - different wording and/or coding agent:
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {session.siblings.map((sib) => {
                    const sibAgent = getAgentInfo(sib.agent);
                    return (
                      <Link
                        key={sib.session_id}
                        href={`/sessions/${sib.session_id}?category=${session.category}`}
                        className="rounded-full border border-border bg-bg px-2 py-0.5 text-[11px] text-muted transition hover:border-accent hover:text-accent"
                      >
                        Phrasing {sib.phrasing_id.toUpperCase()} · {sibAgent.label}
                      </Link>
                    );
                  })}
                </div>
              </>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] font-medium uppercase tracking-wide text-muted">What the outcome was</dt>
          <dd className="mt-1 space-y-1.5 text-sm text-ink">
            <p>{outcome}</p>
            <p className="text-xs text-muted">
              {session.sources.length} source{session.sources.length === 1 ? "" : "s"} read.
            </p>
            {rivals.length > 0 && (
              <p className="text-xs text-muted">
                Rivals also considered: {rivals.map((r) => `${r.raw_name} (${r.framing})`).join(", ")}
              </p>
            )}
          </dd>
        </div>
      </dl>
    </section>
  );
}


export default async function SessionDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ category?: string }>;
}) {
  const { id } = await params;
  const { category = DEFAULT_CATEGORY } = await searchParams;

  const [session, viewer] = await Promise.all([getSessionDetail(id), getSession()]);
  // The id alone picks the session, so the viewer's own access is checked
  // here: clients see only their category, signed-out visitors only the sample.
  const allowedCategory = viewer ? (viewer.role === "client" ? viewer.category : null) : PUBLIC_SAMPLE_CATEGORY;
  const visible = !!session && (allowedCategory === null || session.category === allowedCategory);

  if (!session || !visible) {
    return (
      <div className="p-8">
        <Link
          href={`/sessions?category=${category}`}
          className="mb-4 flex w-fit items-center gap-1 text-xs text-muted hover:text-ink"
        >
          <ArrowLeft size={12} /> Back to sessions
        </Link>
        <EmptyState title="Session not found" message={`No session "${id}".`} />
      </div>
    );
  }

  return (
    <div className="p-8">
      <Link
        href={`/sessions?category=${session.category}`}
        className="mb-4 flex w-fit items-center gap-1 text-xs text-muted hover:text-ink"
      >
        <ArrowLeft size={12} /> Back to sessions
      </Link>

      <PageHeader
        title={session.session_id}
        meta={`${session.vertical} · ${session.question_id} · phrasing ${session.phrasing_id.toUpperCase()} · ${fmtDate(
          session.asked_at
        )} · runner: ${session.runner}`}
      />

      <AboutThisTest session={session} />

      <section className="mb-6">
        <div className="overflow-hidden rounded-lg border border-border bg-[#1c1c1f]">
          <div className="flex items-center gap-1.5 border-b border-white/10 px-4 py-2">
            <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f56]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#ffbd2e]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#27c93f]" />
            <span className="ml-3 font-mono text-[11px] text-white/50">
              {session.agent} - plan mode
            </span>
          </div>
          <pre className="whitespace-pre-wrap px-4 py-3 font-mono text-xs leading-relaxed text-[#d6ffd6]">
            <code>&gt; {session.prompt}</code>
          </pre>
        </div>
      </section>

      {session.answer_summary && (
        <section className="mb-6 rounded-lg border border-border bg-surface p-4">
          <h2 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
            Answer summary
          </h2>
          <p className="text-sm leading-relaxed text-ink">{session.answer_summary}</p>
        </section>
      )}

      {session.plan_text && (
        <section className="mb-8">
          <h2 className="mb-2 text-sm font-semibold text-ink">Plan</h2>
          <pre className="max-h-[480px] overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-surface p-4 font-mono text-xs leading-relaxed text-ink">
            {session.plan_text}
          </pre>
        </section>
      )}

      <section className="mb-8">
        <h2 className="mb-2 text-sm font-semibold text-ink">Vendors considered</h2>
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <thead className="border-b border-border bg-bg/60">
              <tr>
                <th className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">#</th>
                <th className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">Name</th>
                <th className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">Framing</th>
                <th className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">Reason</th>
                <th className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">Install</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {session.mentions.map((m, i) => (
                <tr key={i} className={m.is_brand ? "bg-accent/[0.06]" : ""}>
                  <td className="px-3 py-2 align-top tabular-nums text-muted">{m.position}</td>
                  <td className="px-3 py-2 align-top">
                    <Link
                      href={m.entity_id ? `/competitors/${m.entity_id}?category=${session.category}` : "#"}
                      className={`font-medium ${m.is_brand ? "text-accent" : "text-ink"} ${
                        m.entity_id ? "hover:underline" : "pointer-events-none"
                      }`}
                    >
                      {m.raw_name}
                    </Link>
                  </td>
                  <td className="px-3 py-2 align-top">
                    <span
                      className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                        FRAMING_STYLE[m.framing] ?? "bg-bg text-muted border-border"
                      }`}
                    >
                      {m.framing}
                    </span>
                  </td>
                  <td className="max-w-xs px-3 py-2 align-top text-xs text-muted">{m.reason ?? "-"}</td>
                  <td className="max-w-xs px-3 py-2 align-top">
                    {m.install_snippet ? (
                      <code className="rounded bg-bg px-1.5 py-0.5 font-mono text-[11px] text-ink">
                        {m.install_snippet}
                      </code>
                    ) : (
                      <span className="text-xs text-muted"> - </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-sm font-semibold text-ink">Sources timeline</h2>
        <ol className="space-y-2">
          {session.sources.map((s) => (
            <li
              key={s.seq}
              className="flex items-start gap-3 rounded-lg border border-border bg-surface p-3"
            >
              <div className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-bg text-muted">
                {s.kind === "search" ? <Search size={11} /> : <CircleDot size={11} />}
              </div>
              <div className="min-w-0 flex-1">
                {s.kind === "search" ? (
                  <div className="text-sm text-ink">
                    <span className="text-xs font-medium uppercase text-muted">search </span>
                    &ldquo;{s.query}&rdquo;
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={s.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="truncate text-sm font-medium text-ink hover:text-accent hover:underline"
                      >
                        {s.title || s.url}
                      </a>
                      {s.tag && <TagChip tag={s.tag} />}
                      {s.cited_in_answer && (
                        <span className="flex items-center gap-0.5 rounded-full border border-positive/30 bg-positive/10 px-2 py-0.5 text-[11px] font-medium text-positive">
                          <Check size={10} /> cited
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[11px] text-muted">{s.url}</div>
                    {s.used_for && (
                      <div className="mt-1 text-xs text-muted">{s.used_for}</div>
                    )}
                  </>
                )}
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
