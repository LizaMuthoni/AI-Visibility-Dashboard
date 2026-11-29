"use client";

import { useEffect, useState } from "react";
import { Bot, X, Cloud, KeyRound, Laptop, Copy, Check, Loader2 } from "lucide-react";
import { useConnectionState } from "./useConnectionState";

type View = "choose" | "own-llm" | "local";

interface PutAgentOnItButtonProps {
  category: string;
  /** Ready-to-paste prompt for the "Run it locally" option (paste into the
   *  client's own LLM or local coding agent). */
  localPrompt: string;
  /** When set, the local option copies the full handoff package for this fix
   *  (evidence, customer context, completion criteria, fix reference) instead
   *  of just the short prompt. */
  fixTitle?: string;
  /** Runs the fix on this platform (the existing OpenRouter-backed draft
   *  flow) - called after the popup closes on that choice. */
  onRunPlatform: () => void;
  className?: string;
  compact?: boolean;
}

/** The "Put an agent on it" button + popup required on every fix: lets the
 *  client choose how a fix gets worked on - this platform's shared agent,
 *  their own connected LLM, or copying a prompt to run with their own local
 *  coding agent. */
export default function PutAgentOnItButton({
  category,
  localPrompt,
  fixTitle,
  onRunPlatform,
  className = "",
  compact = false,
}: PutAgentOnItButtonProps) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("choose");
  const [connected, setConnected] = useState(false);
  const [checkingConnection, setCheckingConnection] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [handoff, setHandoff] = useState<string | null>(null);
  const [handoffLoading, setHandoffLoading] = useState(false);
  const conn = useConnectionState(category, open);
  const platformBlocked = conn.loaded && !conn.platformReady;

  useEffect(() => {
    if (view !== "local" || !fixTitle || handoff) return;
    setHandoffLoading(true);
    fetch(`/api/fixes/export?category=${encodeURIComponent(category)}&fixTitle=${encodeURIComponent(fixTitle)}`)
      .then((res) => res.json())
      .then((json) => setHandoff(json?.ok ? json.markdown : null))
      .catch(() => setHandoff(null))
      .finally(() => setHandoffLoading(false));
  }, [view, fixTitle, category, handoff]);

  const copyText = handoff ?? localPrompt;

  useEffect(() => {
    if (!open) return;
    setCheckingConnection(true);
    fetch(`/api/fixes/own-llm?category=${encodeURIComponent(category)}`)
      .then((res) => res.json())
      .then((json) => setConnected(!!json?.connected))
      .catch(() => {})
      .finally(() => setCheckingConnection(false));
  }, [open, category]);

  function close() {
    setOpen(false);
    setView("choose");
    setSaveError(null);
  }

  function handleRunPlatform() {
    setView("choose");
    onRunPlatform();
  }

  async function handleSaveOwnLlm() {
    if (!apiKey.trim() || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const res = await fetch("/api/fixes/own-llm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, apiKey: apiKey.trim() }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setSaveError(json?.error || "Failed to save key");
        return;
      }
      setConnected(true);
      setApiKey("");
      setView("choose");
      onRunPlatform();
    } catch (err) {
      setSaveError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDisconnect() {
    try {
      await fetch(`/api/fixes/own-llm?category=${encodeURIComponent(category)}`, { method: "DELETE" });
      setConnected(false);
    } catch {
      // no-op
    }
  }

  async function handleCopyPrompt() {
    try {
      await navigator.clipboard.writeText(copyText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      if (handoff) {
        // Copying the package is the handoff: record the route and stage.
        fetch("/api/fixes/handoff", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ category, fixTitle }),
        }).catch(() => {});
      }
    } catch {
      // Clipboard API may be unavailable - no-op.
    }
  }

  return (
    <div className={`relative inline-block ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`flex items-center gap-1.5 rounded-md border border-accent/40 bg-accent/10 font-medium text-accent transition hover:bg-accent/20 ${
          compact ? "px-2 py-1 text-[11px]" : "px-2.5 py-1.5 text-xs"
        }`}
      >
        <Bot className={compact ? "h-3 w-3" : "h-3.5 w-3.5"} />
        Put an agent on it
      </button>

      {open && (
        <div className="absolute left-0 top-full z-30 mt-2 w-80 rounded-lg border border-border bg-popover p-3 shadow-xl">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-semibold text-ink">
              {view === "choose" && "How should this run?"}
              {view === "own-llm" && "Use your OpenRouter key"}
              {view === "local" && "Run it locally"}
            </p>
            <button type="button" onClick={close} aria-label="Close" className="text-muted hover:text-ink">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {view === "choose" && (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={handleRunPlatform}
                disabled={platformBlocked}
                className="flex w-full items-center gap-2 rounded-md border border-border bg-bg px-2.5 py-2 text-left text-xs text-ink transition hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-border disabled:hover:text-ink"
              >
                <Cloud className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Run it on this platform
                  <span className="block text-[10px] text-muted">
                    {platformBlocked ? "Not available right now - the platform's model key isn't configured." : "Uses the built-in agent, no setup needed."}
                  </span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => setView("own-llm")}
                className="flex w-full items-center gap-2 rounded-md border border-border bg-bg px-2.5 py-2 text-left text-xs text-ink transition hover:border-accent hover:text-accent"
              >
                <KeyRound className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Use your OpenRouter key
                  {connected && !checkingConnection ? (
                    <span className="ml-1.5 rounded-full bg-positive/15 px-1.5 py-0.5 text-[10px] text-positive">
                      Connected
                    </span>
                  ) : (
                    <span className="block text-[10px] text-muted">Fixes run on your own OpenRouter account.</span>
                  )}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setView("local")}
                className="flex w-full items-center gap-2 rounded-md border border-border bg-bg px-2.5 py-2 text-left text-xs text-ink transition hover:border-accent hover:text-accent"
              >
                <Laptop className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Run it locally
                  <span className="block text-[10px] text-muted">
                    {conn.assistant.state === "connected"
                      ? "Your assistant is connected - it can fetch this fix itself, or copy the handoff package."
                      : conn.assistant.state === "waiting"
                        ? "Your assistant is set up but hasn't connected yet. Copy the handoff package meanwhile."
                        : "Copy a handoff package for your own LLM or coding agent."}
                  </span>
                </span>
              </button>
            </div>
          )}

          {view === "own-llm" && (
            <div className="space-y-2">
              {connected ? (
                <>
                  <p className="text-xs text-muted">
                    This category already has its own OpenRouter key connected - fixes here run on it instead of the
                    platform&apos;s shared agent.
                  </p>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={handleRunPlatform}
                      className="flex-1 rounded-md bg-accent px-2.5 py-1.5 text-xs font-medium text-accent-ink transition hover:bg-accent/90"
                    >
                      Run now
                    </button>
                    <button
                      type="button"
                      onClick={handleDisconnect}
                      className="rounded-md border border-border px-2.5 py-1.5 text-xs text-muted transition hover:text-ink"
                    >
                      Disconnect
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-xs text-muted">
                    Paste an OpenRouter API key (openrouter.ai/keys). Future &quot;Put an agent on it&quot; runs for this
                    category will use it instead of the shared platform key.
                  </p>
                  <input
                    type="password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="sk-or-v1-…"
                    className="w-full rounded-md border border-border bg-bg px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
                  />
                  {saveError && <p className="text-[11px] text-warning">{saveError}</p>}
                  <button
                    type="button"
                    onClick={handleSaveOwnLlm}
                    disabled={!apiKey.trim() || saving}
                    className="flex w-full items-center justify-center gap-1.5 rounded-md bg-accent px-2.5 py-1.5 text-xs font-medium text-accent-ink transition hover:bg-accent/90 disabled:opacity-50"
                  >
                    {saving && <Loader2 className="h-3 w-3 animate-spin" />}
                    {saving ? "Connecting…" : "Connect & run"}
                  </button>
                </>
              )}
            </div>
          )}

          {view === "local" && (
            <div className="space-y-2">
              <p className="text-xs text-muted">
                {handoff
                  ? "Copy this handoff package into your own LLM or local coding agent. It carries the evidence, your context and constraints, the completion criteria and the fix reference to report back with."
                  : "Copy this prompt into your own LLM or local coding agent."}
              </p>
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-bg p-2.5 font-mono text-[11px] leading-relaxed text-ink">
                {handoffLoading ? "Preparing the handoff package…" : copyText}
              </pre>
              <button
                type="button"
                onClick={handleCopyPrompt}
                className="flex w-full items-center justify-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-ink transition hover:border-accent hover:text-accent"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Copied" : handoff ? "Copy handoff package" : "Copy prompt"}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
