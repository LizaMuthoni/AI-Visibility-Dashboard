"use client";

import { useEffect, useState, useCallback } from "react";
import { Loader2, Copy, Check, CheckCircle2, Plug, Siren } from "lucide-react";
import { timeAgo } from "@/lib/format";

type ClientTarget = "claude_desktop" | "claude_ai" | "chatgpt";

const CLIENT_TABS: { id: ClientTarget; label: string }[] = [
  { id: "claude_desktop", label: "Claude Desktop" },
  { id: "claude_ai", label: "Claude.ai" },
  { id: "chatgpt", label: "ChatGPT" },
];

interface ProviderStatus {
  connected: boolean;
  accountLabel: string | null;
  lastUsedAt: string | null;
}

/** Step-by-step setup for the MCP server (app/api/mcp) - the reverse of
 *  Open Elsewhere: instead of pushing a prompt out to the client's own
 *  LLM, this lets their Claude/ChatGPT/Cursor pull Agent Squared's data
 *  in. Polls /api/integrations so the status banner flips to "Connected"
 *  on its own the moment their LLM makes its first real call - no manual
 *  "I did it" button needed. */
export default function OpenEverywherePanel({ category, brand }: { category: string; brand: string }) {
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [activeClient, setActiveClient] = useState<ClientTarget>("claude_desktop");
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(() => {
    fetch(`/api/integrations?category=${encodeURIComponent(category)}`)
      .then((res) => res.json())
      .then((json) => {
        const p = (json?.providers ?? []).find((x: { id: string }) => x.id === "mcp");
        if (p) setStatus({ connected: p.connected, accountLabel: p.accountLabel, lastUsedAt: p.lastUsedAt });
      })
      .catch(() => {});
  }, [category]);

  useEffect(() => {
    loadStatus();
    const interval = setInterval(loadStatus, 6000);
    return () => clearInterval(interval);
  }, [loadStatus]);

  async function handleGenerate() {
    setGenerating(true);
    setError(null);
    try {
      const res = await fetch("/api/integrations/mcp/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json?.error || "Failed to generate token");
        return;
      }
      setRevealedToken(json.token);
      loadStatus();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGenerating(false);
    }
  }

  async function handleDisconnect() {
    setDisconnecting(true);
    try {
      await fetch("/api/integrations/mcp/disconnect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category }),
      });
      setRevealedToken(null);
      loadStatus();
    } finally {
      setDisconnecting(false);
    }
  }

  async function handleCopy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API may be unavailable - no-op.
    }
  }

  const tokenForSnippets = revealedToken ?? "<your token from Step 1>";

  const snippets: Record<ClientTarget, { steps: string[]; code: string }> = {
    claude_desktop: {
      steps: [
        "Open Claude Desktop → Settings → Developer → Edit Config.",
        "Add this under mcpServers, then restart Claude Desktop.",
      ],
      code: JSON.stringify(
        { mcpServers: { "agent-squared": { url: "https://app.agentsq.co/api/mcp", headers: { Authorization: `Bearer ${tokenForSnippets}` } } } },
        null,
        2
      ),
    },
    claude_ai: {
      steps: ["On claude.ai, go to Settings → Connectors → Add custom connector.", "Paste the URL and header below."],
      code: `URL: https://app.agentsq.co/api/mcp\nHeader: Authorization: Bearer ${tokenForSnippets}`,
    },
    chatgpt: {
      steps: [
        "In ChatGPT, go to Settings → Connectors (requires Developer Mode / a plan supporting custom MCP connectors).",
        "Add a custom connector with the URL and header below.",
      ],
      code: `URL: https://app.agentsq.co/api/mcp\nHeader: Authorization: Bearer ${tokenForSnippets}`,
    },
  };

  const active = snippets[activeClient];
  const isConnected = !!status?.connected && !!status?.lastUsedAt;
  const isWaiting = !!status?.connected && !status?.lastUsedAt;

  return (
    <div className="max-w-2xl space-y-5">
      <div
        className={`flex items-center gap-2.5 rounded-lg border p-3 text-sm font-medium ${
          isConnected
            ? "border-positive/40 bg-positive/10 text-positive-ink"
            : isWaiting
              ? "border-warning/40 bg-warning/10 text-warning-ink"
              : "border-border bg-bg text-muted"
        }`}
      >
        {isConnected ? (
          <>
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            Connected - your LLM last checked in {timeAgo(status?.lastUsedAt)}
          </>
        ) : isWaiting ? (
          <>
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
            Token generated - waiting for your LLM&apos;s first connection…
          </>
        ) : (
          <>
            <Plug className="h-4 w-4 shrink-0" />
            Not set up yet for {brand}
          </>
        )}
      </div>

      <div className="rounded-lg border border-border bg-surface p-4">
        <h2 className="text-sm font-semibold text-ink">Step 1 - Generate your connection token</h2>
        <p className="mt-1 text-xs text-muted">Scoped to {brand} only - your LLM can never see another category&apos;s data.</p>
        {revealedToken ? (
          <div className="mt-2.5 space-y-1.5">
            <div className="flex items-center gap-1.5">
              <code className="block flex-1 break-all rounded border border-warning/40 bg-warning-soft px-2 py-1 text-[11px] font-medium text-warning-ink">
                {revealedToken}
              </code>
              <button
                type="button"
                onClick={() => handleCopy(revealedToken)}
                className="shrink-0 rounded-md border border-border p-1.5 text-muted transition hover:text-accent"
                aria-label="Copy token"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
            <p className="text-[11px] text-muted">Copy this now - it won&apos;t be shown again.</p>
          </div>
        ) : (
          <button
            type="button"
            onClick={handleGenerate}
            disabled={generating}
            className="mt-2.5 flex items-center gap-1.5 rounded-full bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink transition hover:bg-accent/90 disabled:opacity-50"
          >
            {generating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {status?.connected ? "Generate a new token" : "Generate token"}
          </button>
        )}
        {error && <p className="mt-1.5 text-[11px] text-warning">{error}</p>}
      </div>

      <div className="rounded-lg border border-border bg-surface p-4">
        <h2 className="text-sm font-semibold text-ink">Step 2 - Connect your LLM</h2>
        <div className="mt-2.5 flex gap-1.5">
          {CLIENT_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveClient(t.id)}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                activeClient === t.id ? "border-accent bg-accent text-accent-ink" : "border-border bg-bg text-muted hover:text-ink"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <ol className="mt-2.5 list-decimal space-y-0.5 pl-4 text-xs text-muted">
          {active.steps.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
        <pre className="mt-2 overflow-x-auto rounded border border-border bg-bg px-2.5 py-2 text-[11px] text-ink">{active.code}</pre>
        {!revealedToken && <p className="mt-1.5 text-[11px] text-muted">Using the placeholder above? Swap it for the real token from Step 1.</p>}
      </div>

      <div className="rounded-lg border border-border bg-surface p-4">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
          <Siren className="h-3.5 w-3.5 text-accent" />
          Step 3 - Verify
        </h2>
        <p className="mt-1 text-xs text-muted">
          Ask your LLM something like &ldquo;Use the Agent Squared tools to check our visibility overview.&rdquo; The banner above flips to
          Connected automatically within a few seconds of its first real call - no need to refresh this page.
        </p>
      </div>

      {status?.connected && (
        <button
          type="button"
          onClick={handleDisconnect}
          disabled={disconnecting}
          className="text-[11px] font-medium text-muted underline hover:text-warning disabled:opacity-50"
        >
          {disconnecting ? "Revoking…" : "Revoke this token"}
        </button>
      )}
    </div>
  );
}
