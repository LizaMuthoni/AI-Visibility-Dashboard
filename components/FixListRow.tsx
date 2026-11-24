import TagChip from "./TagChip";
import type { FixRow } from "@/lib/queries";
import { CHANGE_STATE_LABELS, OUTCOME_LABELS } from "@/lib/fixWorkflow";

const STATUS_STYLES: Record<FixRow["status"], string> = {
  done: "border-positive/30 bg-positive/10 text-positive",
  in_progress: "border-warning/30 bg-warning/10 text-warning",
  ignored: "border-border bg-bg text-muted",
  open: "border-accent/30 bg-accent/10 text-accent",
};

const STATUS_LABELS: Record<FixRow["status"], string> = {
  open: "Open",
  in_progress: "In progress",
  done: "Done",
  ignored: "Ignored",
};

interface FixListRowProps {
  fix: FixRow;
  verticalLabel: string | null;
  onOpen: () => void;
}

/** Compact, clickable fix row for the Fix List table - opens the detail
 *  side panel (FixDetailPanel) instead of expanding inline. */
export default function FixListRow({ fix, verticalLabel, onOpen }: FixListRowProps) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full flex-wrap items-center gap-3 border-b border-border px-4 py-3 text-left transition last:border-0 hover:bg-bg"
    >
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-ink">
        {fix.rank}
      </span>
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-label">{fix.title}</span>
      {fix.surface_tag && <TagChip tag={fix.surface_tag} />}
      {verticalLabel && <span className="shrink-0 text-xs text-caption">{verticalLabel}</span>}
      {fix.uplift_estimate && (
        <span className="hidden shrink-0 max-w-[220px] truncate text-[11px] text-caption md:block">
          {fix.uplift_estimate}
        </span>
      )}
      {fix.change_state !== "none" && (
        <span className="hidden shrink-0 text-[11px] text-caption lg:block">{CHANGE_STATE_LABELS[fix.change_state]}</span>
      )}
      <span className="hidden shrink-0 text-[11px] text-caption md:block">
        Outcome: {OUTCOME_LABELS[fix.measured_outcome]}
      </span>
      <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLES[fix.status]}`}>
        {STATUS_LABELS[fix.status]}
      </span>
    </button>
  );
}

export { STATUS_LABELS, STATUS_STYLES };
