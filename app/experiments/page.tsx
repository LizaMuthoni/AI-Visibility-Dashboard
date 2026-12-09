import { DEFAULT_CATEGORY } from "@/lib/defaultCategory";
import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import Collapsible from "@/components/Collapsible";
import { TableContainer, THead, TBody, TR, TH, TD } from "@/components/Table";
import { listExperimentReports } from "@/lib/metrics";
import { VARIANT_LABELS, type ExperimentReport, type VariantVerdict } from "@/lib/experiments";
import { pct } from "@/lib/format";
import { requireFeature } from "@/lib/featureGate";

const VERDICT_LABELS: Record<VariantVerdict, string> = {
  better: "Better",
  no_difference: "No clear difference",
  worse: "Worse",
  too_few_sessions: "Too few sessions",
};

const VERDICT_STYLES: Record<VariantVerdict, string> = {
  better: "bg-positive/15 text-positive border-positive/30",
  no_difference: "bg-bg text-muted border-border",
  worse: "bg-warning-soft text-warning-ink border-warning/40",
  too_few_sessions: "bg-transparent text-muted border-border",
};

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";
}

function ExperimentCard({ report }: { report: ExperimentReport }) {
  const comparisons = new Map(report.comparisons.map((c) => [c.variant_id, c]));
  const taskIds = report.variants[0]?.by_task.map((t) => t.task_id) ?? [];
  const nSessions = report.variants.reduce((sum, v) => sum + v.n_sessions, 0);

  return (
    <Collapsible
      title={report.experiment_id}
      defaultOpen
      meta={
        <span className="text-xs text-muted">
          {nSessions} sessions · {formatDate(report.generated_at)}
        </span>
      }
    >
      <p className="mb-3 text-sm text-ink">{report.hypothesis}</p>

      <TableContainer>
        <THead>
          <TR>
            <TH className="w-56">Docs version</TH>
            <TH className="text-right">Sessions</TH>
            <TH className="text-right">Tasks solved</TH>
            <TH className="text-right">Checks passed</TH>
            <TH className="text-right">Pages opened</TH>
            <TH className="w-72">Against current docs</TH>
          </TR>
        </THead>
        <TBody>
          {report.variants.map((v) => {
            const c = comparisons.get(v.variant_id);
            return (
              <TR key={v.variant_id}>
                <TD>
                  <div className="text-sm font-medium">{VARIANT_LABELS[v.kind] ?? v.kind}</div>
                  <div className="font-mono text-[11px] text-muted">{v.variant_id}</div>
                </TD>
                <TD className="text-right tabular-nums">
                  {v.n_sessions}
                  {v.kind !== "current" && v.n_exposed < v.n_sessions && (
                    <div className="text-[11px] text-muted">{v.n_exposed} saw the docs</div>
                  )}
                </TD>
                <TD className="text-right tabular-nums">
                  {pct(v.success_rate)}
                  <div className="text-[11px] text-muted">
                    {v.n_success} of {v.n_sessions}
                  </div>
                </TD>
                <TD className="text-right tabular-nums">{pct(v.check_rate)}</TD>
                <TD className="text-right tabular-nums">{v.mean_fetches.toFixed(1)}</TD>
                <TD>
                  {c ? (
                    <div className="space-y-1">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${VERDICT_STYLES[c.verdict]}`}
                      >
                        {VERDICT_LABELS[c.verdict]}
                      </span>
                      <div className="text-xs text-muted">{c.reason}</div>
                    </div>
                  ) : (
                    <span className="text-xs text-muted">Baseline</span>
                  )}
                </TD>
              </TR>
            );
          })}
        </TBody>
      </TableContainer>

      <details className="mt-3 text-xs">
        <summary className="cursor-pointer text-muted hover:text-ink">By task and check</summary>
        <TableContainer>
          <THead>
            <TR>
              <TH className="w-64">Task / check</TH>
              {report.variants.map((v) => (
                <TH key={v.variant_id} className="text-right">
                  {v.variant_id}
                </TH>
              ))}
            </TR>
          </THead>
          <TBody>
            {taskIds.flatMap((taskId) => [
              <TR key={taskId}>
                <TD className="text-xs font-medium">{taskId}</TD>
                {report.variants.map((v) => {
                  const t = v.by_task.find((x) => x.task_id === taskId);
                  return (
                    <TD key={v.variant_id} className="text-right text-xs font-medium tabular-nums">
                      {t && t.n_sessions > 0 ? `${t.n_success}/${t.n_sessions}` : "-"}
                    </TD>
                  );
                })}
              </TR>,
              ...report.variants[0].by_check
                .filter((check) => check.task_id === taskId)
                .map((check) => (
                  <TR key={`${taskId}-${check.check_id}`}>
                    <TD className="pl-6 text-xs text-muted">{check.label}</TD>
                    {report.variants.map((v) => {
                      const row = v.by_check.find((x) => x.task_id === taskId && x.check_id === check.check_id);
                      return (
                        <TD key={v.variant_id} className="text-right text-xs tabular-nums text-muted">
                          {row ? pct(row.pass_rate) : "-"}
                        </TD>
                      );
                    })}
                  </TR>
                )),
            ])}
          </TBody>
        </TableContainer>
      </details>

      {report.notes.length > 0 && (
        <ul className="mt-3 space-y-0.5 text-xs text-muted">
          {report.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
    </Collapsible>
  );
}

export default async function ExperimentsPage({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  const { category = DEFAULT_CATEGORY } = await searchParams;
  await requireFeature("experiments", category);
  const reports = await listExperimentReports(category);

  return (
    <div className="p-8">
      <PageHeader
        title="Experiments"
        meta="Docs and quick-start versions tested with coding agents. Each version gets the same tasks and search results; only the docs differ."
      />
      {reports.length === 0 ? (
        <EmptyState title="No experiments have been run for this category yet" />
      ) : (
        <div className="space-y-3">
          {reports.map((report) => (
            <ExperimentCard key={report.experiment_id} report={report} />
          ))}
        </div>
      )}
    </div>
  );
}
