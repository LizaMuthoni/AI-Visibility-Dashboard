import Link from "next/link";
import { ArrowLeft, Search, Check, CircleDot } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import TagChip from "@/components/TagChip";
import RankBadge from "@/components/RankBadge";
import { getSessionDetail } from "@/lib/queries";
import { fmtDate } from "@/lib/format";

const FRAMING_STYLE: Record<string, string> = {
  recommended: "bg-positive/15 text-positive border-positive/30",
  alternative: "bg-warning/20 text-warning-ink border-warning/40",
  mentioned: "bg-bg text-muted border-border",
  negative: "bg-accent/10 text-accent border-accent/30",
};

export default async function SessionDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ category?: string }>;
}) {
  const { id } = await params;
  const { category = "cloudinary" } = await searchParams;

  const session = await getSessionDetail(id);

  if (!session) {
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

      <section className="mb-6">
        <div className="overflow-hidden rounded-lg border border-border bg-ink">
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
        <h2 className="mb-2 text-sm font-semibold text-ink">Vendors named</h2>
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
