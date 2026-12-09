"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, Plus } from "lucide-react";
import { MAX_PHRASING, PROMPT_PHRASINGS, type EffectivePrompt, type PromptPhrasing, type PromptStatus } from "@/lib/promptOverrides";

const STATUS_BADGES: Partial<Record<PromptStatus, { label: string; className: string }>> = {
  edited: { label: "Edited", className: "bg-accent-soft text-accent" },
  added: { label: "Added", className: "bg-positive-soft text-positive-ink" },
  off: { label: "Off", className: "bg-neutral-soft text-muted" },
};

export function PromptStatusBadge({ status }: { status: PromptStatus }) {
  const badge = STATUS_BADGES[status];
  if (!badge) return null;
  return <span className={`mt-1 inline-block rounded-full px-1.5 py-px text-[10px] font-medium ${badge.className}`}>{badge.label}</span>;
}

async function save(body: Record<string, unknown>): Promise<string | null> {
  const res = await fetch("/api/prompts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => null);
  return res.ok && json?.ok ? null : json?.error || "Couldn't save.";
}

/** The edit / add form, as a dialog over the page. */
function PromptDialog({
  title,
  initial,
  onSave,
  onClose,
}: {
  title: string;
  initial: { intent: string; phrasings: Record<PromptPhrasing, string> };
  onSave: (value: { intent: string; phrasings: Record<PromptPhrasing, string> }) => Promise<string | null>;
  onClose: () => void;
}) {
  const [intent, setIntent] = useState(initial.intent);
  const [phrasings, setPhrasings] = useState(initial.phrasings);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const problem = await onSave({ intent, phrasings });
    setSaving(false);
    if (problem) setError(problem);
    else onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="w-full max-w-lg space-y-3 rounded-lg border border-border bg-surface p-4 shadow-xl">
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        <p className="text-xs text-muted">
          Write each phrasing the way a developer would prompt a coding agent, for example &quot;build me a deep-linking setup for my app&quot;. One is enough;
          the next run uses whatever you save.
        </p>
        <label className="block text-xs text-muted">
          What it tests (optional)
          <input
            value={intent}
            onChange={(e) => setIntent(e.target.value)}
            maxLength={200}
            className="mt-1 w-full rounded-md border border-border bg-bg px-2 py-1.5 text-sm text-ink outline-none focus:border-accent"
          />
        </label>
        {PROMPT_PHRASINGS.map((k) => (
          <label key={k} className="block text-xs text-muted">
            Phrasing {k.toUpperCase()}
            <textarea
              value={phrasings[k]}
              onChange={(e) => setPhrasings((p) => ({ ...p, [k]: e.target.value }))}
              maxLength={MAX_PHRASING}
              rows={2}
              className="mt-1 w-full rounded-md border border-border bg-bg px-2 py-1.5 text-sm text-ink outline-none focus:border-accent"
            />
          </label>
        ))}
        {error && <p className="text-xs text-warning">{error}</p>}
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-full px-3 py-1 text-xs text-muted hover:text-ink">
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-xs font-medium text-accent-ink hover:bg-accent/90 disabled:opacity-50"
          >
            {saving && <Loader2 className="h-3 w-3 animate-spin" />}
            Save
          </button>
        </div>
      </form>
    </div>
  );
}

/** Edit and turn off / on, beside one prompt (JA-09). */
export function PromptActions({ category, prompt }: { category: string; prompt: EffectivePrompt }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const off = prompt.status === "off";

  async function toggle() {
    setBusy(true);
    setError(null);
    const problem = await save({ category, action: off ? "on" : "off", questionId: prompt.id });
    setBusy(false);
    if (problem) setError(problem);
    else router.refresh();
  }

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
      <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center gap-1 font-medium text-accent hover:underline">
        <Pencil className="h-3 w-3" />
        Edit
      </button>
      <button type="button" onClick={toggle} disabled={busy} className="text-muted hover:text-ink disabled:opacity-50">
        {off ? "Turn on" : "Turn off"}
      </button>
      {error && <span className="text-warning">{error}</span>}
      {editing && (
        <PromptDialog
          title={`Edit ${prompt.id}`}
          initial={{ intent: prompt.intent ?? "", phrasings: { a: prompt.phrasing_a ?? "", b: prompt.phrasing_b ?? "", c: prompt.phrasing_c ?? "" } }}
          onClose={() => setEditing(false)}
          onSave={async (v) => {
            const problem = await save({ category, action: "edit", questionId: prompt.id, intent: v.intent, phrasings: v.phrasings });
            if (!problem) router.refresh();
            return problem;
          }}
        />
      )}
    </div>
  );
}

/** "Add a prompt" for one use case (JA-09). */
export function AddPromptButton({ category, vertical, verticalName }: { category: string; vertical: string; verticalName: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">
        <Plus className="h-3.5 w-3.5" />
        Add a prompt
      </button>
      {open && (
        <PromptDialog
          title={`Add a prompt to ${verticalName}`}
          initial={{ intent: "", phrasings: { a: "", b: "", c: "" } }}
          onClose={() => setOpen(false)}
          onSave={async (v) => {
            const problem = await save({ category, action: "add", vertical, intent: v.intent, phrasings: v.phrasings });
            if (!problem) router.refresh();
            return problem;
          }}
        />
      )}
    </>
  );
}
