"use client";

import { useState } from "react";
import { ArrowRight } from "lucide-react";
import type { RunListItem } from "@/lib/run-store";

interface ScopeDelta {
  key: string;
  baseline: {
    brand_seen: { n: number; mean: number | null; min: number | null; max: number | null };
    first_pick: { n: number; mean: number | null; min: number | null; max: number | null };
  };
  compared: {
    brand_seen: { n: number; mean: number | null; min: number | null; max: number | null };
    first_pick: { n: number; mean: number | null; min: number | null; max: number | null };
  };
  brand_seen_delta: number | null;
  first_pick_delta: number | null;
}

interface ComparisonResponse {
  ok: boolean;
  error?: string;
  comparison?: {
    questions: ScopeDelta[];
    verticals: ScopeDelta[];
    control: {
      available: boolean;
      question_ids: string[];
      baseline: ScopeDelta["baseline"] | null;
      compared: ScopeDelta["compared"] | null;
      brand_seen_delta: number | null;
      first_pick_delta: number | null;
      questions: ScopeDelta[];
      verticals: ScopeDelta[];
    };
    config_differences: Array<{ key: string; baseline: unknown; compared: unknown }>;
  };
}

function formatDelta(value: number | null): string {
  if (value === null) return "-";
  const points = value * 100;
  return `${points > 0 ? "+" : ""}${points.toFixed(1)} pp`;
}

function formatSpread(spread: { n: number; mean: number | null; min: number | null; max: number | null }): string {
  if (spread.mean === null || spread.min === null || spread.max === null) return "-";
  return `${(spread.mean * 100).toFixed(1)}% (${(spread.min * 100).toFixed(1)} to ${(spread.max * 100).toFixed(1)}; n=${spread.n})`;
}

function MetricRows({ title, rows }: { title: string; rows: ScopeDelta[] }) {
  return (
    <div>
      <h4 className="mb-2 text-xs font-semibold uppercase text-muted">{title}</h4>
      {rows.length === 0 ? (
        <p className="text-xs text-muted">No comparable rows.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-muted">
              <tr><th className="py-2 pr-4 font-medium">{title.includes("question") ? "Question" : "Vertical"}</th><th className="py-2 pr-4 font-medium">Brand considered (base to run)</th><th className="py-2 pr-4 font-medium">Delta</th><th className="py-2 pr-4 font-medium">Installed (base to run)</th><th className="py-2 font-medium">Delta</th></tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key} className="border-b border-border/60">
                  <td className="py-2 pr-4 font-mono">{row.key}</td>
                  <td className="py-2 pr-4 tabular-nums">{formatSpread(row.baseline.brand_seen)} to {formatSpread(row.compared.brand_seen)}</td>
                  <td className="py-2 pr-4 tabular-nums">{formatDelta(row.brand_seen_delta)}</td>
                  <td className="py-2 pr-4 tabular-nums">{formatSpread(row.baseline.first_pick)} to {formatSpread(row.compared.first_pick)}</td>
                  <td className="py-2 tabular-nums">{formatDelta(row.first_pick_delta)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function RunsCompare({ category, runs }: { category: string; runs: RunListItem[] }) {
  const [baseline, setBaseline] = useState(runs[1]?.run_id ?? "");
  const [compared, setCompared] = useState(runs[0]?.run_id ?? "");
  const [result, setResult] = useState<ComparisonResponse | null>(null);
  const [loading, setLoading] = useState(false);

  async function compare() {
    setLoading(true);
    setResult(null);
    try {
      const params = new URLSearchParams({ category, baseline, compared });
      const response = await fetch(`/api/runs/compare?${params}`);
      setResult(await response.json() as ComparisonResponse);
    } catch (error) {
      setResult({ ok: false, error: error instanceof Error ? error.message : String(error) });
    } finally {
      setLoading(false);
    }
  }

  if (runs.length === 0) return null;

  return (
    <section className="mb-6 border-y border-border py-5">
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <h2 className="text-sm font-semibold text-ink">Experiment runs</h2>
        <span className="text-xs text-muted">{runs.length} recorded</span>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs text-muted">
          Baseline
          <select value={baseline} onChange={(event) => setBaseline(event.target.value)} className="min-w-64 rounded border border-border bg-surface px-2 py-1.5 text-ink">
            {runs.map((run) => <option key={run.run_id} value={run.run_id}>{run.started_at.slice(0, 16).replace("T", " ")} · {String(run.config.model ?? run.runner)} · {run.run_id.slice(0, 8)}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted">
          Compared
          <select value={compared} onChange={(event) => setCompared(event.target.value)} className="min-w-64 rounded border border-border bg-surface px-2 py-1.5 text-ink">
            {runs.map((run) => <option key={run.run_id} value={run.run_id}>{run.started_at.slice(0, 16).replace("T", " ")} · {String(run.config.model ?? run.runner)} · {run.run_id.slice(0, 8)}</option>)}
          </select>
        </label>
        <button type="button" onClick={compare} disabled={loading || !baseline || !compared || baseline === compared} className="inline-flex items-center gap-2 rounded border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-bg disabled:cursor-not-allowed disabled:opacity-50">
          <ArrowRight className="h-3.5 w-3.5" />
          {loading ? "Comparing..." : "Compare"}
        </button>
      </div>

      {result && !result.ok && <p role="alert" className="mt-3 text-xs text-red-600">{result.error}</p>}
      {result?.ok && result.comparison && (
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <MetricRows title="Targeted questions" rows={result.comparison.questions} />
          <MetricRows title="Targeted verticals" rows={result.comparison.verticals} />
          <div>
            <h4 className="mb-2 text-xs font-semibold uppercase text-muted">Control set</h4>
            {result.comparison.control.available ? (
              <>
                <p className="mb-3 text-xs text-ink">Brand considered {formatSpread(result.comparison.control.baseline!.brand_seen)} to {formatSpread(result.comparison.control.compared!.brand_seen)} ({formatDelta(result.comparison.control.brand_seen_delta)}) · installed {formatSpread(result.comparison.control.baseline!.first_pick)} to {formatSpread(result.comparison.control.compared!.first_pick)} ({formatDelta(result.comparison.control.first_pick_delta)}) · {result.comparison.control.question_ids.length} questions</p>
                <MetricRows title="Control questions" rows={result.comparison.control.questions} />
                <div className="mt-4"><MetricRows title="Control verticals" rows={result.comparison.control.verticals} /></div>
              </>
            ) : (
              <p className="text-xs text-muted">Control comparison unavailable for these runs.</p>
            )}
          </div>
          <div>
            <h4 className="mb-2 text-xs font-semibold uppercase text-muted">Configuration differences</h4>
            {result.comparison.config_differences.length === 0 ? (
              <p className="text-xs text-muted">No differences.</p>
            ) : (
              <ul className="space-y-1 text-xs text-ink">
                {result.comparison.config_differences.map((difference) => (
                  <li key={difference.key}><span className="font-mono">{difference.key}</span>: {JSON.stringify(difference.baseline)} → {JSON.stringify(difference.compared)}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
