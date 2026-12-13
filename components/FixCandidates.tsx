import Link from "next/link";
import Collapsible from "@/components/Collapsible";
import TagChip from "@/components/TagChip";
import type { CandidateType, Confidence, FixCandidate, FixCandidates as Candidates } from "@/lib/opportunities";

const TYPE_LABELS: Record<CandidateType, string> = {
  own_page_loses: "Your page loses",
  rival_page_wins: "Rival page wins",
  third_party_gap: "Not considered on a site agents read",
  missing_from_vertical: "Missing from a vertical",
  named_not_picked: "Considered",
  setup_failed: "Setup fails",
  profile_gap: "Loses on a tech stack",
};

const CONFIDENCE_STYLES: Record<Confidence, string> = {
  high: "bg-positive/15 text-positive border-positive/30",
  medium: "bg-warning/20 text-warning-ink border-warning/40",
  low: "bg-transparent text-muted border-border",
};

function Evidence({ candidate, category }: { candidate: FixCandidate; category: string }) {
  const { evidence } = candidate;
  return (
    <details className="mt-2 text-xs">
      <summary className="cursor-pointer text-muted hover:text-ink">Evidence</summary>
      <div className="mt-2 space-y-2 border-l border-border pl-3">
        {evidence.urls.length > 0 && (
          <ul className="space-y-1">
            {evidence.urls.map((u) => (
              <li key={u.url}>
                <a href={u.url} target="_blank" rel="noreferrer" className="break-all font-mono text-[11px] text-ink hover:underline">
                  {u.url}
                </a>
                <span className="text-muted"> - {u.note}</span>
              </li>
            ))}
          </ul>
        )}
        {evidence.winners.length > 0 && (
          <p>
            <span className="text-muted">Installed instead: </span>
            {evidence.winners.map((w) => `${w.name} (${w.count})`).join(", ")}
          </p>
        )}
        {evidence.reasons && evidence.reasons.length > 0 && (
          <div>
            <p className="text-muted">What the agents said:</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {evidence.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </div>
        )}
        {evidence.searches && evidence.searches.length > 0 && (
          <p>
            <span className="text-muted">Searches: </span>
            {evidence.searches.map((s) => `"${s.query}" (${s.count})`).join(", ")}
          </p>
        )}
        {candidate.question_ids.length > 0 && (
          <p>
            <span className="text-muted">Questions: </span>
            <span className="font-mono text-[11px]">{candidate.question_ids.join(", ")}</span>
          </p>
        )}
        <p className="flex flex-wrap gap-x-2 gap-y-0.5">
          <span className="text-muted">Sessions:</span>
          {evidence.session_ids.map((sid) => (
            <Link
              key={sid}
              href={`/sessions/${encodeURIComponent(sid)}?category=${encodeURIComponent(category)}`}
              className="font-mono text-[11px] text-ink hover:underline"
            >
              {sid}
            </Link>
          ))}
          {evidence.n_failed > evidence.session_ids.length && (
            <span className="text-muted">and {evidence.n_failed - evidence.session_ids.length} more</span>
          )}
        </p>
      </div>
    </details>
  );
}

/** Fix candidates generated from failed sessions (T-09), for admins and the
 *  team to review. Clients only see the fix list itself. */
export default function FixCandidates({ data, category }: { data: Candidates | null; category: string }) {
  if (!data || data.candidates.length === 0) return null;
  const fresh = data.candidates.filter((c) => !c.covered_by_fix).length;

  return (
    <div id="fix-candidates" className="mt-6 scroll-mt-4">
      <Collapsible
        title="Suggested from sessions"
        defaultOpen
        meta={
          <span className="text-xs text-muted">
            {data.candidates.length} candidate{data.candidates.length === 1 ? "" : "s"}, {fresh} not on the list
          </span>
        }
      >
        <p className="mb-3 text-xs text-muted">
          Generated from the {data.n_sessions} sessions in this study by grouping the ones the brand lost. They are drafts:
          review the evidence, then promote one into the fix list with{" "}
          <code className="font-mono text-[11px] text-ink">npm run fixes:generate -- --category {category} --promote &lt;id&gt;</code>.
          Only admins and the team see this section.
        </p>
        <ol className="space-y-3">
          {data.candidates.map((c) => (
            <li key={c.id} className="rounded-md border border-border bg-bg p-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-medium text-muted">{TYPE_LABELS[c.type]}</span>
                <TagChip tag={c.surface_tag} />
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4 ${CONFIDENCE_STYLES[c.confidence.level]}`}
                  title={`At least ${Math.round(c.confidence.score * 100)}% of these sessions fail this way (95% lower bound)`}
                >
                  {c.confidence.level} confidence
                </span>
                {c.covered_by_fix && (
                  <span className="text-[11px] text-muted">
                    Covered by fix #{c.covered_by_fix.rank}: {c.covered_by_fix.title}
                  </span>
                )}
              </div>
              <h3 className="mt-1.5 text-sm font-medium text-ink">{c.title}</h3>
              <p className="mt-0.5 text-xs tabular-nums text-muted">
                Lost {c.evidence.n_failed} of {c.evidence.n_sessions} sessions in scope, {Math.round(c.impact * 100)}% of the study
              </p>
              <p className="mt-2 text-sm text-ink">{c.action}</p>
              <p className="mt-1 text-xs text-muted">{c.why}</p>
              <p className="mt-1 break-all font-mono text-[11px] text-muted">{c.id}</p>
              <Evidence candidate={c} category={category} />
            </li>
          ))}
        </ol>
      </Collapsible>
    </div>
  );
}
