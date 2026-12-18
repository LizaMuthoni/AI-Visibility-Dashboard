import { DEFAULT_CATEGORY } from "@/lib/defaultCategory";
import Link from "next/link";
import { Layers } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import FilterChips from "@/components/FilterChips";
import RankBadge from "@/components/RankBadge";
import EmptyState, { NO_STUDY_YET_MESSAGE, NO_STUDY_ACTION } from "@/components/EmptyState";
import { TableContainer, THead, TBody, TR, TH, TD } from "@/components/Table";
import { getSessionsList, getVerticals } from "@/lib/queries";
import { getTechStack } from "@/lib/metrics";
import { getCategoryRuns } from "@/lib/run-store";
import { getSession } from "@/lib/auth/session";
import RunsCompare from "@/components/RunsCompare";
import { getAgentInfo, getRunnerLabel } from "@/lib/agents";
import { truncate, pct } from "@/lib/format";
import { BUILT_ITSELF_LABEL } from "@/lib/builtItself";
import { currentGroup } from "@/lib/agentGroupServer";

export default async function SessionsPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; vertical?: string }>;
}) {
  const { category = DEFAULT_CATEGORY, vertical } = await searchParams;
  const group = currentGroup();
  const [verticals, sessions, techStack, runs, viewer] = await Promise.all([
    getVerticals(category),
    group.then((tier) => getSessionsList(category, vertical, undefined, undefined, tier)),
    group.then((tier) => getTechStack(category, tier)),
    getCategoryRuns(category, false).catch(() => []),
    getSession(),
  ]);

  const chipItems = [
    { label: "All verticals", href: `/sessions?category=${category}`, active: !vertical },
    ...verticals.map((v) => ({
      label: v.name,
      href: `/sessions?category=${category}&vertical=${v.slug}`,
      active: vertical === v.slug,
    })),
  ];

  return (
    <div className="p-8">
      <PageHeader
        title="Sessions"
        meta={`${sessions.length} recorded agent session${sessions.length === 1 ? "" : "s"}.`}
      />

      {viewer && <RunsCompare category={category} runs={runs} />}

      {techStack.length > 0 && (
        <section className="mb-6">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
            <Layers className="h-3.5 w-3.5" />
            Installed stack by vertical
          </div>
          <div className="flex flex-wrap gap-2">
            {techStack.map((t) => (
              <div
                key={t.vertical}
                title={`${t.label}: ${t.vendor} (${pct(t.first_pct)} installed, ${t.n_sessions} sessions)`}
                className="rounded-lg border border-border bg-surface px-3 py-2"
              >
                <div className="text-[11px] text-muted">{t.label}</div>
                <div className={`text-sm font-medium ${t.role === "brand" ? "text-accent" : "text-ink"}`}>
                  {t.vendor} · {pct(t.first_pct)}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <FilterChips items={chipItems} />

      {sessions.length === 0 ? (
        <EmptyState title="No sessions found" message={NO_STUDY_YET_MESSAGE} action={NO_STUDY_ACTION} />
      ) : (
        <TableContainer>
          <THead>
            <TR>
              <TH className="w-40">Session</TH>
              <TH className="w-28">Vertical</TH>
              <TH className="w-16">Phrasing</TH>
              <TH>Prompt</TH>
              <TH className="w-28">Agent</TH>
              <TH className="w-32">Runner</TH>
              <TH className="w-36">Installed</TH>
              <TH className="w-28">Brand position</TH>
              <TH className="w-20 text-right">Sources</TH>
            </TR>
          </THead>
          <TBody>
            {sessions.map((s) => (
              <TR key={s.session_id}>
                <TD>
                  <Link
                    prefetch={false}
                    href={`/sessions/${s.session_id}?category=${category}`}
                    className="font-mono text-xs font-medium text-accent hover:underline"
                  >
                    {s.session_id}
                  </Link>
                </TD>
                <TD className="text-xs text-muted">{s.vertical}</TD>
                <TD className="text-xs uppercase text-muted">{s.phrasing_id}</TD>
                <TD className="max-w-md text-xs text-ink">{truncate(s.prompt, 110)}</TD>
                <TD className="text-xs text-muted">{getAgentInfo(s.agent).label}</TD>
                <TD>
                  <span className="inline-flex shrink-0 items-center rounded-full border border-border bg-bg px-2 py-0.5 text-[11px] font-medium leading-4 text-muted">
                    {getRunnerLabel(s.runner)}
                  </span>
                </TD>
                <TD className="text-xs font-medium text-ink">
                  {s.winner ?? "-"}
                  {s.built_itself && (
                    <span className="mt-0.5 block w-fit rounded-full bg-warning-soft px-1.5 py-px text-[10px] font-medium text-warning-ink">{BUILT_ITSELF_LABEL}</span>
                  )}
                </TD>
                <TD>
                  <RankBadge position={s.brand_position} />
                </TD>
                <TD className="text-right tabular-nums text-muted">{s.n_sources}</TD>
              </TR>
            ))}
          </TBody>
        </TableContainer>
      )}
    </div>
  );
}
