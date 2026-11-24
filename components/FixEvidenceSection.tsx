"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import type { FixRow } from "@/lib/queries";

function pct(n: number, total: number): string {
  return total > 0 ? `${Math.round((n / total) * 100)}%` : "-";
}

/** What was observed (facts from the linked sessions), the study they came
 *  from, and how confident we are - kept apart from the fix's authored
 *  explanation and expected benefit. */
export default function FixEvidenceSection({
  fix,
  category,
  canOverride,
}: {
  fix: FixRow;
  category: string;
  canOverride: boolean;
}) {
  const ev = fix.evidence;
  const [confidence, setConfidence] = useState(fix.confidence);
  const [editing, setEditing] = useState(false);
  const [score, setScore] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!ev || !confidence) return null;

  async function save(clear: boolean) {
    if (saving || !confidence) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/fixes/confidence", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, fixTitle: fix.title, score: clear ? null : Number(score), note }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setError(json?.error || "Failed to save");
        return;
      }
      setConfidence(
        clear
          ? { ...confidence, score: confidence.calculated, source: "calculated", override_note: null }
          : { ...confidence, score: Math.round(Number(score)), source: "manual", override_note: note }
      );
      setEditing(false);
      setScore("");
      setNote("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div>
        <div className="text-xs font-medium uppercase tracking-wide text-muted">What we observed</div>
        {ev.sessions === 0 ? (
          <p className="mt-1 text-xs text-muted">No sessions are linked to this fix yet, so there is no observed evidence.</p>
        ) : (
          <ul className="mt-1 space-y-1 text-xs leading-relaxed text-ink">
            <li>
              {ev.sessions} session{ev.sessions === 1 ? "" : "s"} across {ev.questions} buyer question{ev.questions === 1 ? "" : "s"} and{" "}
              {ev.agents.length} agent{ev.agents.length === 1 ? "" : "s"}.
            </li>
            <li>
              Your brand was recommended first in {ev.brand_first} ({pct(ev.brand_first, ev.sessions)}), named but not first in{" "}
              {ev.brand_named_not_first}, and not named in {ev.brand_absent}.
            </li>
            {ev.top_winners.length > 0 && (
              <li>Recommended first instead: {ev.top_winners.map((w) => `${w.name} (${w.count})`).join(", ")}.</li>
            )}
            {ev.sources.length > 0 && (
              <li>
                Cited pages read by agents:{" "}
                {ev.sources.map((s) => `${s.url.replace(/^https?:\/\/(www\.)?/, "")} (${s.sessions_read})`).join(", ")}.
              </li>
            )}
          </ul>
        )}
        {ev.study.first_session_at && (
          <p className="mt-1.5 text-[11px] text-muted">
            Study: sessions asked {new Date(ev.study.first_session_at).toLocaleDateString()}
            {ev.study.last_session_at && ev.study.last_session_at !== ev.study.first_session_at
              ? ` to ${new Date(ev.study.last_session_at).toLocaleDateString()}`
              : ""}
            {ev.study.run_ids.length > 0 ? ` · run${ev.study.run_ids.length === 1 ? "" : "s"} ${ev.study.run_ids.join(", ")}` : ""}.
          </p>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between">
          <div className="text-xs font-medium uppercase tracking-wide text-muted">Confidence</div>
          {canOverride && !editing && (
            <button type="button" onClick={() => setEditing(true)} className="text-[11px] text-muted hover:text-accent">
              Override
            </button>
          )}
        </div>
        <p className="mt-1 text-sm font-semibold text-ink">
          {confidence.score}/100{" "}
          <span className="text-[11px] font-normal text-muted">
            {confidence.source === "manual" ? `set by the team (calculated: ${confidence.calculated})` : "calculated"}
          </span>
        </p>
        {confidence.override_note && <p className="mt-0.5 text-[11px] text-muted">{confidence.override_note}</p>}
        <ul className="mt-1 space-y-0.5 text-[11px] text-muted">
          {confidence.basis.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
        {editing && (
          <div className="mt-2 space-y-1.5 rounded-md border border-border bg-bg p-2.5">
            <input
              type="number"
              min={0}
              max={100}
              value={score}
              onChange={(e) => setScore(e.target.value)}
              placeholder="Score 0-100"
              className="w-full rounded-md border border-border bg-surface px-2 py-1.5 text-xs text-ink outline-none focus:border-accent"
            />
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Why override the calculated score?"
              maxLength={500}
              className="w-full rounded-md border border-border bg-surface px-2 py-1.5 text-xs text-ink outline-none focus:border-accent"
            />
            {error && <p className="text-[11px] text-warning">{error}</p>}
            <div className="flex justify-end gap-1.5">
              {confidence.source === "manual" && (
                <button
                  type="button"
                  onClick={() => save(true)}
                  disabled={saving}
                  className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted hover:text-ink disabled:opacity-50"
                >
                  Use calculated
                </button>
              )}
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted hover:text-ink"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => save(false)}
                disabled={saving || score === "" || note.trim().length < 8}
                className="flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-ink hover:bg-accent/90 disabled:opacity-50"
              >
                {saving && <Loader2 className="h-3 w-3 animate-spin" />}
                Save
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
