"use client";

import { useEffect, useState } from "react";
import { Copy, Check, Loader2, Siren } from "lucide-react";
import FixImpactChart, { type FixChartData } from "./FixImpactChart";
import PutAgentOnItButton from "./PutAgentOnItButton";
import RescueButton from "./RescueButton";
import type { FixRow } from "@/lib/queries";
import { buildFixPrompt, PLACEMENT_DESCRIPTIONS, PLACEMENT_LABELS } from "@/lib/fixPlacement";
import ApprovalQueue from "./ApprovalQueue";
import FixEvidenceSection from "./FixEvidenceSection";
import FixWorkflowSection from "./FixWorkflowSection";
import FixHistory from "./FixHistory";
import AssistantEntry from "./AssistantEntry";
import { CHANGE_STATE_LABELS, ROUTE_LABELS } from "@/lib/fixWorkflow";
import { getAgentInfo } from "@/lib/agents";
import { draftCanBeDeleted } from "@/lib/fixCleanup";
import { costNotice } from "@/lib/costEstimates";
import { checkAgentReady, draftKind, type AgentReadyNote } from "@/lib/agentReadyFormat";
import { useConnectionState } from "./useConnectionState";

const STATUS_OPTIONS: { value: FixRow["status"]; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "in_progress", label: "In progress" },
  { value: "done", label: "Done" },
  { value: "ignored", label: "Ignored" },
];

export type FixDetailTab = "todo" | "sources" | "prompt" | "draft" | "track" | "stuck";

export const FIX_DETAIL_TABS: { key: FixDetailTab; label: string }[] = [
  { key: "todo", label: "What to do" },
  { key: "sources", label: "Sources" },
  { key: "prompt", label: "Prompt" },
  { key: "draft", label: "Draft" },
  { key: "track", label: "Track" },
  { key: "stuck", label: "Stuck" },
];

// A real note, not a token effort - mirrors the server-side minimum in
// app/api/fixes/status/route.ts so the Confirm button and the API agree.
const MIN_NOTE_LENGTH = 8;

type ActivationRequest = {
  id: number;
  status: "open" | "in_progress" | "resolved";
  urgency: "low" | "medium" | "high";
  deliverable_note: string | null;
  blockers?: string | null;
  next_step?: string | null;
  completion_evidence?: string | null;
  created_at: string;
};
type RetestSpread = { n: number; mean: number | null; min: number | null; max: number | null };
type RetestScope = { n_sessions: number; brand_seen: RetestSpread; first_pick: RetestSpread };
type RetestSide = {
  run_id: string;
  is_legacy: boolean;
  config: Record<string, unknown>;
  measured_from: string;
  measured_to: string;
  session_ids: string[];
};
type FixRetest = {
  id: number;
  baseline_computed_at: string | null;
  baseline_brand_seen_pct: number | null;
  retest_computed_at: string | null;
  retest_brand_seen_pct: number | null;
  result: "pending" | "improved" | "no_change" | "regressed";
  rerun_requested_at: string | null;
  question_ids: string[];
  change_live_at: string | null;
  change_reference: string | null;
  baseline: RetestSide | null;
  retest: RetestSide | null;
  comparison: {
    baseline: RetestScope;
    retest: RetestScope;
    reason: string;
    conditions_changed: string[];
    config_differences: { key: string; baseline: unknown; compared: unknown }[];
    questions: { question_id: string; baseline: RetestScope; retest: RetestScope; brand_seen_delta: number | null }[];
  } | null;
  /** IMP-06: whether the stored result can be reported, and why not. */
  check?: { reportable: boolean; problems: string[]; warnings: string[] };
};

const RETEST_RESULT_LABELS: Record<FixRetest["result"], string> = {
  pending: "Pending retest",
  improved: "Improved",
  no_change: "No material change",
  regressed: "Regressed",
};

function formatSpread(spread: RetestSpread): string {
  if (spread.mean === null) return "—";
  const mean = `${(spread.mean * 100).toFixed(0)}%`;
  if (spread.n < 2 || spread.min === null || spread.max === null || spread.min === spread.max) return mean;
  return `${mean} (${(spread.min * 100).toFixed(0)}–${(spread.max * 100).toFixed(0)}% over ${spread.n} repeats)`;
}

function describeSide(label: string, side: RetestSide, scope: RetestScope | null): string {
  const dates = `${new Date(side.measured_from).toLocaleDateString()}${side.measured_from.slice(0, 10) === side.measured_to.slice(0, 10) ? "" : `–${new Date(side.measured_to).toLocaleDateString()}`}`;
  const run = side.is_legacy ? "legacy sessions" : `run ${side.run_id.slice(0, 12)}`;
  // Which agents and models ran this side, so a change of either is visible next to the result.
  const agents = [side.config.agent, ...(Array.isArray(side.config.agents) ? side.config.agents : [])].filter((a): a is string => typeof a === "string");
  const models = [side.config.model, ...(Array.isArray(side.config.models) ? side.config.models : [])].filter((m): m is string => typeof m === "string");
  const model = [...agents.map((a) => getAgentInfo(a).label), ...models].map((x) => `, ${x}`).join("");
  const seen = scope ? `${formatSpread(scope.brand_seen)} mentioned · ` : "";
  return `${label}: ${seen}${side.session_ids.length} sessions · ${run}${model} · ${dates}`;
}
type Owner = { id: string; name: string };
type Revision = { id: number; action: string; why: string | null; uplift_estimate: string | null; superseded_at: string };
/** The stored (reviewable) version of the draft currently shown. Absent when
 *  fix_drafts storage isn't available - drafts then work as before, unreviewed. */
type StoredDraft = {
  id: number;
  version: number;
  body: string;
  created_at: string;
  created_by: string | null;
  route: string | null;
  approved_at: string | null;
  approved_by: string | null;
  applied_at: string | null;
  applied_reference: string | null;
};


interface FixDetailPanelProps {
  fix: FixRow;
  brand: string;
  category: string;
  chart: FixChartData | null;
  tab: FixDetailTab;
  readOnly?: boolean;
  canOverrideConfidence?: boolean;
  onStatusChange: (status: FixRow["status"]) => void;
}

export default function FixDetailPanel({ fix, brand, category, chart, tab, readOnly = false, canOverrideConfidence = false, onStatusChange }: FixDetailPanelProps) {
  const [copied, setCopied] = useState(false);
  const [savingStatus, setSavingStatus] = useState(false);
  const [issueUrl, setIssueUrl] = useState(fix.issue_url);
  const [creatingIssue, setCreatingIssue] = useState(false);
  const [issueError, setIssueError] = useState<string | null>(null);
  const [pendingStatus, setPendingStatus] = useState<FixRow["status"] | null>(null);
  const [statusNote, setStatusNote] = useState("");
  const [statusError, setStatusError] = useState<string | null>(null);
  // Bumped after a change made here, so the History section reloads (IMP-10).
  const [historyVersion, setHistoryVersion] = useState(0);
  const [draft, setDraft] = useState<string | null>(null);
  const [draftCopied, setDraftCopied] = useState(false);
  const [draftingAgent, setDraftingAgent] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [revising, setRevising] = useState(false);
  const [revisionFeedback, setRevisionFeedback] = useState("");
  const [showRevisionBox, setShowRevisionBox] = useState(false);
  const [draftPushed, setDraftPushed] = useState(false);
  const [issuePending, setIssuePending] = useState(false);
  const [draftMeta, setDraftMeta] = useState<StoredDraft | null>(null);
  const [draftHistory, setDraftHistory] = useState<StoredDraft[]>([]);
  const [viewing, setViewing] = useState<StoredDraft | null>(null);
  const [approvalPolicy, setApprovalPolicy] = useState<{ canApprove: boolean; reason: string | null } | null>(null);
  const [draftContext, setDraftContext] = useState<string[] | null>(null);
  const [formatNotes, setFormatNotes] = useState<AgentReadyNote[] | null>(null);
  const [approving, setApproving] = useState(false);
  const conn = useConnectionState(category, !readOnly);
  const [showPaste, setShowPaste] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [pasting, setPasting] = useState(false);
  const [showApplyBox, setShowApplyBox] = useState(false);
  const [applyReference, setApplyReference] = useState("");
  const [applying, setApplying] = useState(false);
  const [changeState, setChangeState] = useState<FixRow["change_state"]>(fix.change_state);
  const [changeStateSaving, setChangeStateSaving] = useState(false);
  const [retests, setRetests] = useState<FixRetest[]>([]);
  const [retestsLoading, setRetestsLoading] = useState(false);
  const [retestBusy, setRetestBusy] = useState(false);
  const [retestError, setRetestError] = useState<string | null>(null);
  // A retest the server asked to confirm first because the change is too new (IMP-06).
  const [retestConfirm, setRetestConfirm] = useState<{ warning: string; rerunFor?: number; rerun: boolean } | null>(null);
  const [activationRequests, setActivationRequests] = useState<ActivationRequest[]>([]);
  const [owners, setOwners] = useState<Owner[]>([]);
  const [ownerId, setOwnerId] = useState<string | null>(fix.owner_id);
  const [ownerSaving, setOwnerSaving] = useState(false);
  const [revisions, setRevisions] = useState<Revision[]>([]);

  useEffect(() => {
    if (tab !== "todo") return;
    fetch(`/api/fixes/revisions?category=${encodeURIComponent(category)}&fixTitle=${encodeURIComponent(fix.title)}`)
      .then((res) => res.json())
      .then((json) => setRevisions(json?.revisions ?? []))
      .catch(() => setRevisions([]));
  }, [tab, category, fix.title]);

  useEffect(() => {
    if (tab !== "track") return;
    fetch("/api/fixes/owners")
      .then((res) => res.json())
      .then((json) => setOwners(json?.owners ?? []))
      .catch(() => setOwners([]));
  }, [tab]);


  useEffect(() => {
    if (tab !== "track") return;
    setRetestsLoading(true);
    fetch(`/api/fixes/retest?category=${encodeURIComponent(category)}&fixTitle=${encodeURIComponent(fix.title)}`)
      .then((res) => res.json())
      .then((json) => setRetests(json?.retests ?? []))
      .catch(() => setRetests([]))
      .finally(() => setRetestsLoading(false));
  }, [tab, category, fix.title]);

  useEffect(() => {
    if (tab !== "track") return;
    fetch(`/api/fixes/activation?category=${encodeURIComponent(category)}&fixTitle=${encodeURIComponent(fix.title)}`)
      .then((res) => res.json())
      .then((json) => setActivationRequests(json?.requests ?? []))
      .catch(() => setActivationRequests([]));
  }, [tab, category, fix.title]);

  useEffect(() => {
    if (tab !== "draft") return;
    // Restore the latest stored draft so the review loop survives closing the
    // panel. Never overwrite a draft the user generated while this loaded.
    fetch(`/api/fixes/drafts?category=${encodeURIComponent(category)}&fixTitle=${encodeURIComponent(fix.title)}`)
      .then((res) => res.json())
      .then((json) => {
        setApprovalPolicy(json?.policy ?? null);
        const all: StoredDraft[] = json?.drafts ?? [];
        setDraftHistory((prev) => (prev.length > 0 ? prev : all));
        const latest = all[0];
        if (!latest) return;
        setDraft((prev) => prev ?? latest.body);
        setDraftMeta((prev) => prev ?? latest);
        if (latest.applied_at) setChangeState("implemented");
      })
      .catch(() => {});
  }, [tab, category, fix.title]);

  async function handleSetChangeState(next: FixRow["change_state"]) {
    if (changeStateSaving || next === changeState) return;
    setChangeStateSaving(true);
    try {
      const res = await fetch("/api/fixes/status", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, fixTitle: fix.title, changeState: next }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.ok) setChangeState(next);
    } finally {
      setChangeStateSaving(false);
    }
  }

  async function handleSetOwner(nextOwnerId: string | null) {
    if (ownerSaving || nextOwnerId === ownerId) return;
    setOwnerSaving(true);
    try {
      const res = await fetch("/api/fixes/status", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, fixTitle: fix.title, ownerId: nextOwnerId }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.ok) setOwnerId(nextOwnerId);
    } finally {
      setOwnerSaving(false);
    }
  }

  async function handleRequestRerun(retestId?: number, confirm = false) {
    if (retestBusy) return;
    setRetestBusy(true);
    setRetestError(null);
    setRetestConfirm(null);
    try {
      const res = await fetch("/api/fixes/retest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, fixTitle: fix.title, requestRerun: true, confirm }),
      });
      const json = await res.json().catch(() => null);
      if (json?.needsConfirm) {
        setRetestConfirm({ warning: json.error, rerun: true, rerunFor: retestId });
      } else if (!res.ok || !json?.ok) {
        setRetestError(json?.error || "Failed to request a rerun");
      } else {
        setRetests((prev) => (retestId ? prev.map((r) => (r.id === json.retest.id ? json.retest : r)) : [json.retest, ...prev]));
      }
    } catch {
      setRetestError("Failed to request a rerun");
    } finally {
      setRetestBusy(false);
    }
  }

  async function handleStartRetest(confirm = false) {
    if (retestBusy) return;
    setRetestBusy(true);
    setRetestError(null);
    setRetestConfirm(null);
    try {
      const res = await fetch("/api/fixes/retest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, fixTitle: fix.title, confirm }),
      });
      const json = await res.json().catch(() => null);
      if (json?.needsConfirm) {
        setRetestConfirm({ warning: json.error, rerun: false });
      } else if (!res.ok || !json?.ok) {
        setRetestError(json?.error || "Failed to start a retest");
      } else {
        setRetests((prev) => [json.retest, ...prev]);
        setHistoryVersion((v) => v + 1);
      }
    } catch {
      setRetestError("Failed to start a retest");
    } finally {
      setRetestBusy(false);
    }
  }

  async function handleCompareRetest(retestId: number) {
    if (retestBusy) return;
    setRetestBusy(true);
    setRetestError(null);
    try {
      const res = await fetch("/api/fixes/retest", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, retestId }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setRetestError(json?.error || "Failed to compare - wait for the next scheduled run first.");
      } else {
        setRetests((prev) => prev.map((r) => (r.id === retestId ? json.retest : r)));
        setHistoryVersion((v) => v + 1);
      }
    } catch {
      setRetestError("Failed to compare - wait for the next scheduled run first.");
    } finally {
      setRetestBusy(false);
    }
  }

  const prompt = buildFixPrompt(fix, brand);
  const shownMeta = viewing ?? draftMeta;

  async function handleDraft() {
    if (draftingAgent) return;
    setDraftingAgent(true);
    setDraftError(null);
    try {
      const res = await fetch("/api/fixes/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          brand,
          title: fix.title,
          action: fix.action,
          why: fix.why,
          sources: fix.model_urls,
          surfaceTag: fix.surface_tag,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setDraftError(json?.error || "Failed to generate a draft");
      } else {
        setDraft(json.draft);
        setDraftMeta(json.stored ?? null);
        if (json.stored) setDraftHistory((prev) => [json.stored, ...prev]);
        setViewing(null);
        setDraftContext(json.contextApplied ?? []);
        setFormatNotes(json.formatNotes ?? []);
        setChangeState("draft_returned");
        // The server records the route and draft_returned state itself.
      }
    } catch (err) {
      setDraftError((err as Error).message);
    } finally {
      setDraftingAgent(false);
    }
  }

  async function handleCopyDraft() {
    const text = viewing?.body ?? draft;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setDraftCopied(true);
      setTimeout(() => setDraftCopied(false), 2000);
    } catch {
      // Clipboard API may be unavailable - no-op.
    }
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API may be unavailable (e.g. insecure context) - no-op.
    }
  }

  async function handleStatusChange(next: FixRow["status"], note?: string) {
    if (next === fix.status || savingStatus) return;
    // open->in_progress and in_progress->done need a short, real note first -
    // ask for it inline instead of letting the status move with no context.
    const trimmedNote = note?.trim() ?? "";
    const needsNote = (next === "in_progress" || next === "done") && trimmedNote.length < MIN_NOTE_LENGTH;
    if (needsNote) {
      setPendingStatus(next);
      setStatusNote(note ?? "");
      setStatusError(null);
      return;
    }
    // Reopening something already marked Done is the one transition that's
    // easy to click by accident and genuinely undoes completed work - make
    // sure that's intentional.
    if (fix.status === "done" && next !== "done") {
      if (!window.confirm(`"${fix.title}" is marked Done. Reopen it and lose that "shipped" state?`)) return;
    }
    setPendingStatus(null);
    setStatusError(null);
    onStatusChange(next);
    setSavingStatus(true);
    try {
      const res = await fetch("/api/fixes/status", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, fixTitle: fix.title, status: next, note: trimmedNote || undefined }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        onStatusChange(fix.status);
        setStatusError(json?.error || "Failed to update status - try again.");
      } else {
        setHistoryVersion((v) => v + 1);
      }
    } catch {
      onStatusChange(fix.status);
      setStatusError("Failed to update status - try again.");
    } finally {
      setSavingStatus(false);
    }
  }

  async function handleCreateIssue() {
    if (creatingIssue) return;
    setCreatingIssue(true);
    setIssueError(null);
    try {
      const res = await fetch("/api/fixes/issue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Push the reviewed/revised draft itself when one exists, instead
        // of only ever the generic deterministic prompt - this is the
        // "push" step of the draft -> review -> revise -> push loop.
        body: JSON.stringify({ category, title: fix.title, body: draft ?? prompt, draftId: draftMeta?.id }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setIssueError(json?.error || "Failed to create issue");
      } else if (json.pendingApproval) {
        setIssuePending(true);
      } else {
        setIssueUrl(json.url);
        setDraftPushed(true);
      }
    } catch (err) {
      setIssueError((err as Error).message);
    } finally {
      setCreatingIssue(false);
    }
  }

  async function handleReviseDraft() {
    if (revising || !draft) return;
    setRevising(true);
    setDraftError(null);
    try {
      const res = await fetch("/api/fixes/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          brand,
          title: fix.title,
          action: fix.action,
          why: fix.why,
          surfaceTag: fix.surface_tag,
          previousDraft: draft,
          feedback: revisionFeedback,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setDraftError(json?.error || "Failed to revise the draft");
      } else {
        setDraft(json.draft);
        setDraftMeta(json.stored ?? null);
        if (json.stored) setDraftHistory((prev) => [json.stored, ...prev]);
        setViewing(null);
        setDraftContext(json.contextApplied ?? []);
        setFormatNotes(json.formatNotes ?? []);
        setShowRevisionBox(false);
        setRevisionFeedback("");
        setDraftPushed(false);
        setShowApplyBox(false);
      }
    } catch (err) {
      setDraftError((err as Error).message);
    } finally {
      setRevising(false);
    }
  }

  async function handlePasteDraft() {
    if (pasting || pasteText.trim().length < 20) return;
    setPasting(true);
    setDraftError(null);
    try {
      const res = await fetch("/api/fixes/drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, fixTitle: fix.title, body: pasteText }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setDraftError(json?.error || "Failed to save the draft");
      } else {
        setDraft(json.stored.body);
        setDraftMeta(json.stored);
        setDraftHistory((prev) => [json.stored, ...prev]);
        setViewing(null);
        setDraftContext(null);
        setFormatNotes(checkAgentReady(json.stored.body, draftKind({ surfaceTag: fix.surface_tag, title: fix.title, action: fix.action })));
        setChangeState((c) => (c === "none" ? "draft_returned" : c));
        setPasteText("");
        setShowPaste(false);
      }
    } catch (err) {
      setDraftError((err as Error).message);
    } finally {
      setPasting(false);
    }
  }

  /** IMP-02: delete a draft nobody has approved. The next newest one, if any, becomes the current draft. */
  async function handleDeleteDraft(target: StoredDraft) {
    if (!window.confirm("Delete this draft? This can't be undone.")) return;
    const res = await fetch(`/api/fixes/drafts?category=${encodeURIComponent(category)}&draftId=${target.id}`, { method: "DELETE" });
    const json = await res.json().catch(() => null);
    if (!res.ok || json?.ok === false) {
      window.alert(json?.error || "Couldn't delete the draft.");
      return;
    }
    const rest = draftHistory.filter((d) => d.id !== target.id);
    setDraftHistory(rest);
    setViewing(null);
    setDraftMeta(rest[0] ?? null);
    setDraft(rest[0]?.body ?? null);
  }

  async function handleDraftAction(action: "approve" | "apply") {
    if (!draftMeta || approving || applying) return;
    const setBusy = action === "approve" ? setApproving : setApplying;
    setBusy(true);
    setDraftError(null);
    try {
      const res = await fetch("/api/fixes/drafts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, draftId: draftMeta.id, action, reference: applyReference }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setDraftError(json?.error || `Failed to ${action} the draft`);
      } else {
        setDraftMeta(json.draft);
        setDraftHistory((prev) => prev.map((d) => (d.id === json.draft.id ? json.draft : d)));
        if (action === "apply") {
          setChangeState("implemented");
          setShowApplyBox(false);
          setApplyReference("");
        }
      }
    } catch (err) {
      setDraftError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-label">{fix.title}</h2>
          <p className="mt-0.5 select-all font-mono text-[10px] text-caption" title="Quote this when reporting back from your own assistant. It stays the same after edits and new studies.">
            Fix ID: {fix.fix_id}
          </p>
          {fix.placement && (
            <p className="mt-1 text-xs text-muted">
              <span className="font-medium text-ink">{PLACEMENT_LABELS[fix.placement]}.</span> {PLACEMENT_DESCRIPTIONS[fix.placement]}
            </p>
          )}
        </div>
        {!readOnly && (
        <div className="flex shrink-0 flex-col items-end gap-1.5">
        <a
          href={`/agentsq-plugin?category=${encodeURIComponent(category)}&returnTo=${encodeURIComponent(
            `/fixes?category=${category}&fix=${fix.fix_id}&tab=track`
          )}&fixTitle=${encodeURIComponent(fix.title)}&fixId=${encodeURIComponent(fix.fix_id)}`}
          className="shrink-0 whitespace-nowrap rounded-full border border-border px-2.5 py-1 text-[11px] font-medium text-muted transition hover:border-accent hover:text-ink"
        >
          {conn.assistant.state === "connected"
            ? `Assistant connected${conn.assistant.lastUsedAt ? ` · used ${new Date(conn.assistant.lastUsedAt).toLocaleDateString()}` : ""}`
            : conn.assistant.state === "waiting"
              ? "Assistant set up · waiting for first use"
              : "Connect your assistant"}
        </a>
        {conn.assistant.state !== "none" && (
          <AssistantEntry
            category={category}
            returnPath={`/fixes?category=${category}&fix=${fix.fix_id}&tab=track`}
            fix={{ fixId: fix.fix_id, title: fix.title }}
          />
        )}
        </div>
        )}
      </div>

      {tab === "todo" && (
        <>
          <div>
            <div className="text-xs font-medium uppercase tracking-wide text-muted">What to do</div>
            <p className="mt-1 text-sm leading-relaxed text-ink">{fix.action}</p>
          </div>
          <FixEvidenceSection fix={fix} category={category} canOverride={canOverrideConfidence} />
          {fix.why && (
            <div>
              <div className="text-xs font-medium uppercase tracking-wide text-muted">Why it matters</div>
              <p className="mt-1 text-xs leading-relaxed text-muted">{fix.why}</p>
            </div>
          )}
          {fix.uplift_estimate && (
            <div>
              <div className="text-xs font-medium uppercase tracking-wide text-muted">Expected benefit</div>
              <p className="mt-1 text-xs leading-relaxed text-muted">{fix.uplift_estimate}</p>
            </div>
          )}
          {chart && (
            <div>
              <div className="text-xs font-medium uppercase tracking-wide text-muted">{chart.title}</div>
              <div className="mt-2 rounded-lg border border-border bg-bg p-3">
                <FixImpactChart bars={chart.bars} />
              </div>
            </div>
          )}
          {revisions.length > 0 && (
            <div>
              <div className="text-xs font-medium uppercase tracking-wide text-muted">Earlier versions</div>
              <p className="mt-1 text-[11px] text-muted">
                This fix was rewritten by a newer study. The text it replaced is kept here.
              </p>
              <ul className="mt-1.5 space-y-2 border-l border-border pl-3">
                {revisions.map((r) => (
                  <li key={r.id} className="text-[11px]">
                    <span className="text-muted">Replaced {new Date(r.superseded_at).toLocaleDateString()}</span>
                    <p className="mt-0.5 text-ink">{r.action}</p>
                    {r.why && <p className="mt-0.5 text-muted">{r.why}</p>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {tab === "sources" && (
        <div>
          {fix.model_urls.length === 0 ? (
            <p className="text-xs text-muted">No sources recorded for this fix.</p>
          ) : (
            <ul className="space-y-2">
              {fix.model_urls.map((u, i) => (
                <li key={i} className="rounded-md border border-border bg-bg p-2.5 text-xs">
                  <a href={u.url} target="_blank" rel="noreferrer noopener" className="font-mono text-accent hover:underline">
                    {u.url}
                  </a>
                  {u.note && <p className="mt-1 text-muted">{u.note}</p>}
                </li>
              ))}
            </ul>
          )}
          {fix.linked_session_ids.length > 0 && (
            <div className="mt-4">
              <div className="text-xs font-medium uppercase tracking-wide text-muted">Supporting sessions</div>
              <p className="mt-1 text-[11px] text-muted">The actual sessions where an agent read one of the sources above.</p>
              <ul className="mt-1.5 flex flex-wrap gap-1.5">
                {fix.linked_session_ids.map((sid) => (
                  <li key={sid}>
                    <a
                      href={`/sessions/${encodeURIComponent(sid)}`}
                      className="rounded-full border border-border bg-bg px-2 py-0.5 text-[11px] font-mono text-accent hover:border-accent hover:underline"
                    >
                      {sid}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {tab === "prompt" && (
        <div>
          <div className="flex items-center justify-between">
            <div className="text-xs font-medium uppercase tracking-wide text-muted">Suggested prompt</div>
            <button
              type="button"
              onClick={handleCopy}
              className="flex items-center gap-1 text-[11px] text-muted transition hover:text-accent"
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <pre className="mt-1.5 whitespace-pre-wrap rounded-md border border-border bg-bg p-3 font-mono text-[11px] leading-relaxed text-ink">
            {prompt}
          </pre>
        </div>
      )}

      {tab === "draft" && (
        <div>
          <div className="flex items-center justify-between">
            <div className="text-xs font-medium uppercase tracking-wide text-muted">Agent-drafted content</div>
            {draft && (
              <button
                type="button"
                onClick={handleCopyDraft}
                className="flex items-center gap-1 text-[11px] text-muted transition hover:text-accent"
              >
                {draftCopied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {draftCopied ? "Copied" : "Copy"}
              </button>
            )}
          </div>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Has an agent write the actual replacement copy for this fix - ready to paste, grounded in the sources above.
          </p>
          {!draft && (
            <div className="mt-2">
              <PutAgentOnItButton category={category} localPrompt={prompt} fixTitle={fix.title} onRunPlatform={handleDraft} />
              {draftingAgent && (
                <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted">
                  <Loader2 className="h-3 w-3 animate-spin" /> Agent is drafting…
                </p>
              )}
            </div>
          )}
          {draftError && <p className="mt-1 text-[11px] text-warning">{draftError}</p>}
          {!readOnly && (
            <div className="mt-2">
              {showPaste ? (
                <div className="space-y-1.5 rounded-md border border-border bg-bg p-2.5">
                  <label className="text-[11px] font-medium text-ink">Draft from your own LLM or coding agent</label>
                  <textarea
                    autoFocus
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    rows={5}
                    placeholder="Paste the content it produced. It is saved as a new version that still needs approval."
                    className="w-full resize-none rounded-md border border-border bg-surface px-2 py-1.5 text-xs text-ink placeholder-muted outline-none focus:border-accent"
                  />
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowPaste(false)}
                      className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted hover:text-ink"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handlePasteDraft}
                      disabled={pasting || pasteText.trim().length < 20}
                      className="flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-ink hover:bg-accent/90 disabled:opacity-50"
                    >
                      {pasting && <Loader2 className="h-3 w-3 animate-spin" />}
                      Save draft
                    </button>
                  </div>
                </div>
              ) : (
                <button type="button" onClick={() => setShowPaste(true)} className="text-[11px] text-muted underline-offset-2 hover:text-accent hover:underline">
                  Paste a draft from your own LLM
                </button>
              )}
            </div>
          )}
          {draft && (
            <>
              <pre className="mt-1.5 whitespace-pre-wrap rounded-md border border-border bg-bg p-3 font-mono text-[11px] leading-relaxed text-ink">
                {viewing ? viewing.body : draft}
              </pre>
              {shownMeta && (
                <p className="mt-1.5 text-[11px] text-muted">
                  Version {shownMeta.version}{viewing ? " (older)" : ""} ·{" "}
                  {shownMeta.applied_at ? (
                    <span className="text-positive-ink">
                      Applied: {shownMeta.applied_reference}
                      {!shownMeta.approved_at && <span className="text-warning"> (reported without an approval on record)</span>}
                    </span>
                  ) : shownMeta.approved_at ? (
                    <span className="text-positive-ink">
                      Approved by {shownMeta.approved_by} on {new Date(shownMeta.approved_at).toLocaleDateString()}
                    </span>
                  ) : (
                    "Awaiting approval"
                  )}
                </p>
              )}
              {draftHistory.length > 1 && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                  <span className="text-[11px] text-muted">Versions:</span>
                  {draftHistory.map((d, i) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setViewing(i === 0 ? null : d)}
                      className={`rounded-full border px-2 py-0.5 text-[11px] transition ${
                        (viewing?.id ?? draftHistory[0].id) === d.id
                          ? "border-accent text-accent"
                          : "border-border text-muted hover:text-ink"
                      }`}
                      title={d.applied_at ? "Applied" : d.approved_at ? "Approved" : "Not approved"}
                    >
                      v{d.version}
                      {d.applied_at ? " \u2713\u2713" : d.approved_at ? " \u2713" : ""}
                    </button>
                  ))}
                </div>
              )}
              {draftContext && (
                <p className="mt-0.5 text-[11px] text-muted">
                  {draftContext.length > 0
                    ? `Drafted using your saved ${draftContext.join(", ")}.`
                    : "No saved tone or publishing constraints were applied - add them under Preferences in the Context Manager."}
                </p>
              )}
              {formatNotes && !viewing && (
                <div className="mt-1 text-[11px] text-muted" title="Checks from Tom's research on how coding agents read pages (JA-14)">
                  {formatNotes.length === 0 ? (
                    <p>Agent-ready check: nothing flagged.</p>
                  ) : (
                    <>
                      <p className="font-medium text-ink">Agent-ready check</p>
                      <ul className="mt-0.5 list-disc space-y-0.5 pl-4">
                        {formatNotes.map((n) => (
                          <li key={n.id}>{n.message}</li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              )}

              {viewing ? (
                <div className="mt-2">
                  <button
                    type="button"
                    onClick={() => setViewing(null)}
                    className="rounded-full border border-border px-2.5 py-1 text-[11px] font-medium text-muted transition hover:text-ink"
                  >
                    Back to latest version
                  </button>
                </div>
              ) : showRevisionBox ? (
                <div className="mt-2 space-y-1.5 rounded-md border border-border bg-bg p-2.5">
                  <label className="text-[11px] font-medium text-ink">What should change?</label>
                  <textarea
                    autoFocus
                    value={revisionFeedback}
                    onChange={(e) => setRevisionFeedback(e.target.value)}
                    rows={2}
                    placeholder="e.g. Make the headline shorter, drop the comparison table"
                    className="w-full resize-none rounded-md border border-border bg-surface px-2 py-1.5 text-xs text-ink placeholder-muted outline-none focus:border-accent"
                  />
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowRevisionBox(false)}
                      className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted hover:text-ink"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleReviseDraft}
                      disabled={revising}
                      className="flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-ink hover:bg-accent/90 disabled:opacity-50"
                    >
                      {revising && <Loader2 className="h-3 w-3 animate-spin" />}
                      {revising ? "Revising…" : "Revise"}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowRevisionBox(true)}
                      className="rounded-full border border-border px-2.5 py-1 text-[11px] font-medium text-muted transition hover:text-ink"
                    >
                      Request changes
                    </button>
                    {draftMeta && draftCanBeDeleted(draftMeta) && (
                      <button
                        type="button"
                        onClick={() => handleDeleteDraft(draftMeta)}
                        className="rounded-full border border-border px-2.5 py-1 text-[11px] font-medium text-muted transition hover:text-ink"
                      >
                        Delete draft
                      </button>
                    )}
                    {draftMeta && !draftMeta.approved_at && approvalPolicy && !approvalPolicy.canApprove && (
                      <span className="self-center text-[11px] text-muted">{approvalPolicy.reason}</span>
                    )}
                    {draftMeta && !draftMeta.approved_at && (!approvalPolicy || approvalPolicy.canApprove) && (
                      <button
                        type="button"
                        onClick={() => handleDraftAction("approve")}
                        disabled={approving}
                        className="flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-ink hover:bg-accent/90 disabled:opacity-50"
                      >
                        {approving && <Loader2 className="h-3 w-3 animate-spin" />}
                        {approving ? "Approving…" : "Approve draft"}
                      </button>
                    )}
                    {!issueUrl && (!draftMeta || draftMeta.approved_at) && (
                      <button
                        type="button"
                        onClick={handleCreateIssue}
                        disabled={creatingIssue}
                        className="flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-ink hover:bg-accent/90 disabled:opacity-50"
                      >
                        {creatingIssue && <Loader2 className="h-3 w-3 animate-spin" />}
                        {creatingIssue ? "Pushing…" : draftMeta ? "Push to GitHub" : "Looks good - push it"}
                      </button>
                    )}
                    {draftMeta?.approved_at && !draftMeta.applied_at && !showApplyBox && (
                      <button
                        type="button"
                        onClick={() => setShowApplyBox(true)}
                        className="rounded-full border border-border px-2.5 py-1 text-[11px] font-medium text-muted transition hover:text-ink"
                      >
                        Mark as applied
                      </button>
                    )}
                    {draftPushed && <span className="self-center text-[11px] text-positive-ink">Pushed to GitHub ✓</span>}
                    {issuePending && !draftPushed && (
                      <span className="self-center text-[11px] text-muted">Sent for approval - it will be created once approved.</span>
                    )}
                  </div>
                  {showApplyBox && (
                    <div className="mt-2 space-y-1.5 rounded-md border border-border bg-bg p-2.5">
                      <label className="text-[11px] font-medium text-ink">Where was this applied?</label>
                      <input
                        autoFocus
                        value={applyReference}
                        onChange={(e) => setApplyReference(e.target.value)}
                        placeholder="A page URL, PR, commit, or short description"
                        maxLength={500}
                        className="w-full rounded-md border border-border bg-surface px-2 py-1.5 text-xs text-ink placeholder-muted outline-none focus:border-accent"
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setShowApplyBox(false)}
                          className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted hover:text-ink"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDraftAction("apply")}
                          disabled={applying || !applyReference.trim()}
                          className="flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-ink hover:bg-accent/90 disabled:opacity-50"
                        >
                          {applying && <Loader2 className="h-3 w-3 animate-spin" />}
                          {applying ? "Recording…" : "Record"}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
              {issueError && <p className="mt-1 text-[11px] text-warning">{issueError}</p>}
            </>
          )}
        </div>
      )}

      {tab === "track" && (
        <div className="space-y-4">
          <ApprovalQueue category={category} fixTitle={fix.title} showPolicy={false} />
          <div>
            <div className="text-xs font-medium uppercase tracking-wide text-muted">Status</div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {STATUS_OPTIONS.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  onClick={() => handleStatusChange(s.value)}
                  disabled={savingStatus}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
                    fix.status === s.value
                      ? "border-accent bg-accent text-accent-ink"
                      : "border-border bg-bg text-muted hover:text-ink"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
            {pendingStatus && (
              <div className="mt-2 space-y-1.5 rounded-md border border-border bg-bg p-2.5">
                <label className="text-[11px] font-medium text-ink">
                  {pendingStatus === "in_progress" ? "What are you working on?" : "What did you ship?"}
                </label>
                <textarea
                  autoFocus
                  value={statusNote}
                  onChange={(e) => setStatusNote(e.target.value)}
                  rows={2}
                  placeholder={
                    pendingStatus === "in_progress"
                      ? "e.g. Rewriting the pricing page copy to mention our SOC 2 status"
                      : "e.g. Published the updated page, linked the new comparison table"
                  }
                  className="w-full resize-none rounded-md border border-border bg-surface px-2 py-1.5 text-xs text-ink placeholder-muted outline-none focus:border-accent"
                />
                <div className="flex items-center justify-between gap-1.5">
                  <span className={`text-[10px] ${statusNote.trim().length < MIN_NOTE_LENGTH ? "text-muted" : "text-positive-ink"}`}>
                    {Math.min(statusNote.trim().length, MIN_NOTE_LENGTH)}/{MIN_NOTE_LENGTH} min characters
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPendingStatus(null)}
                      className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted hover:text-ink"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStatusChange(pendingStatus, statusNote)}
                      disabled={statusNote.trim().length < MIN_NOTE_LENGTH || savingStatus}
                      className="flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-ink hover:bg-accent/90 disabled:opacity-50"
                    >
                      {savingStatus && <Loader2 className="h-3 w-3 animate-spin" />}
                      Confirm
                    </button>
                  </div>
                </div>
              </div>
            )}
            {!pendingStatus && fix.status === "in_progress" && fix.in_progress_note && (
              <p className="mt-1.5 text-[11px] text-muted">Working on: {fix.in_progress_note}</p>
            )}
            {!pendingStatus && fix.status === "done" && fix.done_note && (
              <p className="mt-1.5 text-[11px] text-muted">Shipped: {fix.done_note}</p>
            )}
            {statusError && <p className="mt-1.5 text-[11px] text-warning">{statusError}</p>}
          </div>

          <FixHistory key={fix.title} category={category} fixTitle={fix.title} version={historyVersion} />

          <div className="rounded-md border border-border bg-bg p-2.5">
            <div className="flex items-center justify-between">
              <div className="text-xs font-medium uppercase tracking-wide text-muted">Owner</div>
              <select
                value={ownerId ?? ""}
                onChange={(e) => handleSetOwner(e.target.value || null)}
                disabled={ownerSaving}
                className="rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] text-ink outline-none disabled:opacity-50"
              >
                <option value="">Unassigned</option>
                {owners.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <FixWorkflowSection fix={fix} category={category} />

          <div className="rounded-md border border-border bg-bg p-2.5">
            <div className="flex items-center justify-between">
              <div className="text-xs font-medium uppercase tracking-wide text-muted">Execution route</div>
              {fix.execution_route && <span className="text-[11px] font-medium text-ink">{ROUTE_LABELS[fix.execution_route]}</span>}
            </div>
            {!fix.execution_route && (
              <p className="mt-1 text-[11px] text-muted">
                Not chosen yet - generating a draft, connecting your own LLM, or calling in the activation team will set this.
              </p>
            )}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {(Object.keys(CHANGE_STATE_LABELS) as FixRow["change_state"][]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => handleSetChangeState(s)}
                  disabled={changeStateSaving}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
                    changeState === s ? "border-accent bg-accent text-accent-ink" : "border-border bg-surface text-muted hover:text-ink"
                  }`}
                >
                  {CHANGE_STATE_LABELS[s]}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] text-muted">
              Distinct from status above - a draft can be returned or a change implemented independent of whether you&apos;ve also marked the
              fix Done.
            </p>
            {activationRequests.length > 0 && (
              <ul className="mt-2 space-y-1.5 border-t border-border pt-2">
                {activationRequests.map((a) => (
                  <li key={a.id} className="text-[11px]">
                    <div className="flex items-center justify-between">
                      <span className="text-muted">
                        Activation ticket #{a.id} · {new Date(a.created_at).toLocaleDateString()}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          a.status === "resolved" ? "bg-positive-soft text-positive-ink" : a.status === "in_progress" ? "bg-accent-soft text-accent" : "bg-neutral-soft text-muted"
                        }`}
                      >
                        {a.status.replace("_", " ")}
                      </span>
                    </div>
                    {a.next_step && <p className="mt-0.5 text-muted">Next step: {a.next_step}</p>}
                    {a.blockers && <p className="mt-0.5 text-warning">Blocked: {a.blockers}</p>}
                    {a.deliverable_note && <p className="mt-0.5 text-muted">Delivered: {a.deliverable_note}</p>}
                    {a.completion_evidence && <p className="mt-0.5 text-positive-ink">Proof: {a.completion_evidence}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-md border border-border bg-bg p-2.5">
            <div className="text-xs font-medium uppercase tracking-wide text-muted">Retest</div>
            <p className="mt-1 text-[11px] text-muted">
              Measures the questions this fix affects before and after the change went live, and only calls it a change when it beats the
              run-to-run noise - a status of Done is never treated as proof of improvement on its own.
            </p>
            {fix.linked_session_ids.length > 0 && (
              <p className="mt-1 text-[11px] text-muted">
                {fix.linked_session_ids.length} supporting session{fix.linked_session_ids.length === 1 ? "" : "s"} linked - an on-demand rerun
                targets only these.
              </p>
            )}
            {retestsLoading ? (
              <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted">
                <Loader2 className="h-3 w-3 animate-spin" /> Loading…
              </p>
            ) : (
              <>
                {!retests.some((r) => r.result === "pending") && (
                  <button
                    type="button"
                    onClick={() => handleStartRetest()}
                    disabled={retestBusy || changeState !== "implemented"}
                    className="mt-2 flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-ink transition hover:border-accent disabled:cursor-not-allowed disabled:opacity-50"
                    title={changeState !== "implemented" ? "Mark the change as implemented first" : undefined}
                  >
                    {retestBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                    {retests.length === 0 ? "Start retest" : "Start a new retest"}
                  </button>
                )}
                {!retests.some((r) => r.result === "pending") && costNotice("fix_retest") && (
                  <p className="mt-1 text-[10px] text-muted">{costNotice("fix_retest")}</p>
                )}
                {retestConfirm && (
                  <div role="alert" className="mt-2 rounded-md border border-warning/40 bg-warning/10 p-2 text-[11px] text-ink">
                    <p>{retestConfirm.warning}</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => (retestConfirm.rerun ? handleRequestRerun(retestConfirm.rerunFor, true) : handleStartRetest(true))}
                        disabled={retestBusy}
                        className="rounded-full border border-border bg-surface px-2.5 py-0.5 font-medium text-ink hover:border-accent disabled:opacity-50"
                      >
                        {retestConfirm.rerun ? "Request rerun anyway" : "Start anyway"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRetestConfirm(null)}
                        className="rounded-full px-2.5 py-0.5 text-muted hover:text-ink"
                      >
                        Wait
                      </button>
                    </div>
                  </div>
                )}
                <ul className="mt-2 space-y-2">
                  {retests.map((r) => {
                    const reported = r.check?.reportable !== false;
                    return (
                    <li key={r.id} className="rounded-md border border-border bg-surface p-2 text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted">
                          {r.question_ids.length > 0
                            ? `${r.question_ids.length} question${r.question_ids.length === 1 ? "" : "s"} this fix affects`
                            : r.baseline
                              ? "All questions (none linked to this fix yet)"
                              : `Baseline ${r.baseline_brand_seen_pct !== null ? `${(r.baseline_brand_seen_pct * 100).toFixed(1)}% mentioned` : "—"}${r.baseline_computed_at ? ` (${new Date(r.baseline_computed_at).toLocaleDateString()})` : ""}`}
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            !reported
                              ? "bg-warning/15 text-warning"
                              : r.result === "improved"
                              ? "bg-positive-soft text-positive-ink"
                              : r.result === "regressed"
                                ? "bg-rival/15 text-rival"
                                : r.result === "no_change"
                                  ? "bg-neutral-soft text-muted"
                                  : "bg-accent-soft text-accent"
                          }`}
                        >
                          {reported ? RETEST_RESULT_LABELS[r.result] : "Not a result"}
                        </span>
                      </div>
                      {r.check && r.check.problems.length + r.check.warnings.length > 0 && (
                        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-warning">
                          {[...r.check.problems, ...r.check.warnings].map((note) => (
                            <li key={note}>{note}</li>
                          ))}
                        </ul>
                      )}
                      {r.change_live_at && (
                        <p className="mt-1 text-muted">
                          Change live {new Date(r.change_live_at).toLocaleDateString()}
                          {r.change_reference ? ` · ${r.change_reference}` : ""}
                        </p>
                      )}
                      {r.baseline && <p className="mt-1 text-muted">{describeSide("Before", r.baseline, r.comparison?.baseline ?? null)}</p>}
                      {r.retest && <p className="mt-0.5 text-muted">{describeSide("After", r.retest, r.comparison?.retest ?? null)}</p>}
                      {r.comparison && (
                        <>
                          <p className={`mt-1 ${reported ? "text-ink" : "text-muted line-through"}`}>{r.comparison.reason}</p>
                          {r.comparison.conditions_changed.length > 0 && (
                            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-warning">
                              {r.comparison.conditions_changed.map((note) => (
                                <li key={note}>{note}</li>
                              ))}
                            </ul>
                          )}
                          <details className="mt-1">
                            <summary className="cursor-pointer text-muted hover:text-ink">By question and supporting sessions</summary>
                            <ul className="mt-1 space-y-0.5">
                              {r.comparison.questions.map((q) => (
                                <li key={q.question_id} className="flex justify-between gap-2">
                                  <span className="truncate font-mono">{q.question_id}</span>
                                  <span className="shrink-0 text-muted">
                                    {formatSpread(q.baseline.brand_seen)} → {formatSpread(q.retest.brand_seen)}
                                  </span>
                                </li>
                              ))}
                            </ul>
                            {r.comparison.config_differences.length > 0 && (
                              <ul className="mt-1 space-y-0.5 text-muted">
                                {r.comparison.config_differences.map((d) => (
                                  <li key={d.key}>
                                    {d.key}: {JSON.stringify(d.baseline)} → {JSON.stringify(d.compared)}
                                  </li>
                                ))}
                              </ul>
                            )}
                            {([
                              { label: "Before", side: r.baseline },
                              { label: "After", side: r.retest },
                            ] as const).map(({ label, side }) =>
                              side ? (
                                <p key={label} className="mt-1 text-muted">
                                  {label} ({side.session_ids.length} sessions):{" "}
                                  {side.session_ids.map((sid, i) => (
                                    <span key={sid}>
                                      {i > 0 && " "}
                                      <a
                                        href={`/sessions/${encodeURIComponent(sid)}?category=${encodeURIComponent(category)}`}
                                        title={sid}
                                        className="underline hover:text-ink"
                                      >
                                        {i + 1}
                                      </a>
                                    </span>
                                  ))}
                                </p>
                              ) : null
                            )}
                          </details>
                        </>
                      )}
                      {r.result === "pending" ? (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleCompareRetest(r.id)}
                            disabled={retestBusy}
                            className="rounded-full border border-border px-2 py-0.5 text-[11px] text-ink hover:border-accent disabled:opacity-50"
                          >
                            Compare against latest run
                          </button>
                          {r.rerun_requested_at ? (
                            <span className="text-muted">
                              Rerun requested {new Date(r.rerun_requested_at).toLocaleDateString()} - waiting on scripts/retest-runner.ts
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleRequestRerun(r.id)}
                              disabled={retestBusy || fix.linked_session_ids.length === 0}
                              className="rounded-full border border-border px-2 py-0.5 text-[11px] text-ink hover:border-accent disabled:opacity-50"
                              title={fix.linked_session_ids.length === 0 ? "No supporting sessions linked yet to target a rerun at" : undefined}
                            >
                              Request on-demand rerun
                            </button>
                          )}
                        </div>
                      ) : (
                        !r.comparison && (
                          <p className="mt-1 text-muted">
                            Retest {r.retest_brand_seen_pct !== null ? `${(r.retest_brand_seen_pct * 100).toFixed(1)}% mentioned` : "—"}
                            {r.retest_computed_at ? ` (${new Date(r.retest_computed_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })})` : ""}
                          </p>
                        )
                      )}
                    </li>
                    );
                  })}
                </ul>
              </>
            )}
            {retestError && <p className="mt-1.5 text-[11px] text-warning">{retestError}</p>}
          </div>
        </div>
      )}

      {tab === "stuck" && (
        <div className="flex flex-col items-center gap-7 rounded-xl border border-rival/40 bg-gradient-to-br from-rival/15 via-rival/5 to-transparent p-8 text-center shadow-sm">
          <div className="flex items-center gap-3">
            <Siren className="h-9 w-9 shrink-0 animate-pulse text-rival" />
            <h2 className="text-2xl font-black uppercase tracking-wide text-rival">Code Red</h2>
            <Siren className="h-9 w-9 shrink-0 animate-pulse text-rival [animation-delay:0.4s]" />
          </div>

          <div className="space-y-2.5">
            <p className="text-lg font-semibold text-ink">Nobody in-house can handle this one?</p>
            <p className="mx-auto max-w-md text-sm leading-relaxed text-muted">
              Pull the alarm on <span className="font-medium text-ink">&ldquo;{fix.title}&rdquo;</span> - the AgentSq team gets
              paged instantly (a real human gets emailed) and jumps in to get it handled.
            </p>
          </div>

          <RescueButton category={category} fixTitle={fix.title} variant="neon" />
        </div>
      )}
    </div>
  );
}
