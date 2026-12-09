"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import type { FixRow } from "@/lib/queries";
import { CHANGE_STATE_LABELS, OUTCOME_LABELS, ROUTE_LABELS } from "@/lib/fixWorkflow";
import { attemptCleanupAction } from "@/lib/fixCleanup";

type Attempt = {
  id: number;
  route: keyof typeof ROUTE_LABELS;
  owner_id: string | null;
  status: "started" | "handoff_sent" | "draft_returned" | "implemented" | "superseded" | "abandoned";
  output_json: string;
  started_at: string;
  handoff_sent_at: string | null;
  draft_returned_at: string | null;
  implemented_at: string | null;
  ended_at: string | null;
};

const STAGES = [
  { key: "handoff_sent", at: "handoff_sent_at" },
  { key: "draft_returned", at: "draft_returned_at" },
  { key: "implemented", at: "implemented_at" },
] as const;

function when(iso: string | null): string {
  return iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "";
}

function isSampleAttempt(attempt: Attempt): boolean {
  try {
    return (JSON.parse(attempt.output_json || "{}") as { sample?: boolean }).sample === true;
  } catch {
    return false;
  }
}

function outputs(attempt: Attempt): string[] {
  try {
    const o = JSON.parse(attempt.output_json || "{}") as Record<string, unknown>;
    return [
      o.issue_url ? `GitHub issue ${o.issue_url}` : "",
      o.activation_request_id ? `Activation ticket #${o.activation_request_id}` : "",
      o.draft_id ? `Draft v${o.draft_version ?? "?"}` : "",
      o.implementation_reference ? `Implemented at ${o.implementation_reference}` : "",
      o.handoff === "mcp" ? "Handoff fetched by a connected assistant" : "",
    ].filter(Boolean);
  } catch {
    return [];
  }
}

/** The fix's stable id, where it is in the workflow, what a retest found, and
 *  every route attempt - including ones a route switch left behind. */
export default function FixWorkflowSection({ fix, category }: { fix: FixRow; category: string }) {
  const [attempts, setAttempts] = useState<Attempt[] | null>(null);
  const [owners, setOwners] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch(`/api/fixes/attempts?category=${encodeURIComponent(category)}&fixId=${encodeURIComponent(fix.fix_id)}`)
      .then((r) => r.json())
      .then((j) => setAttempts(j?.attempts ?? []))
      .catch(() => setAttempts([]));
    fetch("/api/fixes/owners")
      .then((r) => r.json())
      .then((j) => setOwners(Object.fromEntries((j?.owners ?? []).map((o: { id: string; name: string }) => [o.id, o.name]))))
      .catch(() => {});
  }, [category, fix.fix_id]);

  const current = attempts?.find((a) => !a.ended_at) ?? null;
  const isSample = (attempts ?? []).some((a) => isSampleAttempt(a));

  async function cleanUp(a: Attempt) {
    const action = attemptCleanupAction(a.status);
    if (!action) return;
    const ok = window.confirm(
      action === "withdraw"
        ? "Withdraw this attempt? It stays in the history marked as abandoned."
        : "Delete this attempt from the history? This can't be undone."
    );
    if (!ok) return;
    const res = await fetch(`/api/fixes/attempts?category=${encodeURIComponent(category)}&id=${a.id}`, { method: "DELETE" });
    const json = await res.json().catch(() => null);
    if (!res.ok || json?.ok === false) {
      window.alert(json?.error || "Couldn't update the attempt.");
      return;
    }
    setAttempts((prev) =>
      (prev ?? [])
        .map((x) => (x.id === a.id && action === "withdraw" ? { ...x, status: "abandoned" as const, ended_at: new Date().toISOString() } : x))
        .filter((x) => !(x.id === a.id && action === "delete"))
    );
  }

  async function copyId() {
    try {
      await navigator.clipboard.writeText(fix.fix_id);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard unavailable
    }
  }

  return (
    <div className="rounded-md border border-border bg-bg p-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-medium uppercase tracking-wide text-muted">Workflow</div>
        <button type="button" onClick={copyId} className="flex items-center gap-1 font-mono text-[11px] text-muted hover:text-accent" title="Stable fix ID - survives edits and new studies">
          {fix.fix_id} {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
        </button>
      </div>
      {isSample && (
        <p className="mt-1 text-[11px] text-warning">
          Sample walkthrough: some steps below were recorded to demonstrate the workflow, not changes made to a real site.
        </p>
      )}

      <ol className="mt-2 space-y-1">
        {STAGES.map((s) => {
          const at = current?.[s.at] ?? attempts?.find((a) => a[s.at])?.[s.at] ?? null;
          const reached = at !== null || (fix.change_state !== "none" && ["handoff_sent", "draft_returned", "implemented"].indexOf(fix.change_state) >= ["handoff_sent", "draft_returned", "implemented"].indexOf(s.key));
          return (
            <li key={s.key} className="flex items-center gap-2 text-[11px]">
              <span className={`h-2 w-2 rounded-full ${reached ? "bg-positive" : "bg-border"}`} />
              <span className={reached ? "text-ink" : "text-muted"}>{CHANGE_STATE_LABELS[s.key]}</span>
              {at && <span className="text-muted">{when(at)}</span>}
            </li>
          );
        })}
        <li className="flex items-center gap-2 text-[11px]">
          <span className={`h-2 w-2 rounded-full ${fix.measured_outcome === "improved" ? "bg-positive" : fix.measured_outcome === "regressed" ? "bg-warning" : fix.measured_outcome === "no_change" ? "bg-muted" : "bg-border"}`} />
          <span className="text-ink">Measured outcome: {OUTCOME_LABELS[fix.measured_outcome]}</span>
        </li>
      </ol>
      <p className="mt-1.5 text-[11px] text-muted">
        Marking a fix Done does not mean visibility improved - only a completed retest does.
      </p>

      {attempts && attempts.length > 0 && (
        <div className="mt-2 border-t border-border pt-2">
          <div className="text-[11px] font-medium text-ink">Route attempts</div>
          <ul className="mt-1 space-y-1.5">
            {attempts.map((a) => (
              <li key={a.id} className="text-[11px]">
                <span className="font-medium text-ink">{ROUTE_LABELS[a.route]}</span>
                <span className="ml-1.5 text-muted">
                  {a.status === "superseded" ? "switched away" : CHANGE_STATE_LABELS[a.status as keyof typeof CHANGE_STATE_LABELS] ?? "started"}
                  {" · "}started {when(a.started_at)}
                  {a.ended_at ? `, ended ${when(a.ended_at)}` : ""}
                  {a.owner_id && owners[a.owner_id] ? ` · owner ${owners[a.owner_id]}` : ""}
                </span>
                {attemptCleanupAction(a.status) && (
                  <button type="button" onClick={() => cleanUp(a)} className="ml-2 text-muted underline hover:text-ink">
                    {attemptCleanupAction(a.status) === "withdraw" ? "Withdraw" : "Delete"}
                  </button>
                )}
                {outputs(a).map((o) => (
                  <p key={o} className="pl-2 text-muted">{o}</p>
                ))}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
