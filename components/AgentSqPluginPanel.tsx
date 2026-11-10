"use client";

import { useEffect, useState, useCallback } from "react";
import { Loader2, Copy, Check, CheckCircle2, Plug } from "lucide-react";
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

interface McpUsageEntry {
  tool: string;
  preview: string | null;
  created_at: string;
}

/** Step-by-step setup for the MCP server (app/api/mcp) - the reverse of
 *  AgentSq Sandbox: instead of pushing a prompt out to the client's own
 *  LLM, this lets their Claude/ChatGPT/Cursor pull Agent Squared's data
 *  in. Polls /api/integrations so the status banner flips to "Connected"
 *  on its own the moment their LLM makes its first real call - no manual
 *  "I did it" button needed. */
export default function AgentSqPluginPanel({ category, brand }: { category: string; brand: string }) {
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [activeClient, setActiveClient] = useState<ClientTarget>("claude_desktop");
  const [error, setError] = useState<string | null>(null);
  const [usage, setUsage] = useState<McpUsageEntry[] | null>(null);

  const loadUsage = useCallback(() => {
    fetch(`/api/integrations/mcp/usage?category=${encodeURIComponent(category)}`)
      .then((res) => res.json())
      .then((json) => setUsage(json?.usage ?? []))
      .catch(() => {});
  }, [category]);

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
    loadUsage();
    const interval = setInterval(() => {
      loadStatus();
      loadUsage();
    }, 6000);
    return () => clearInterval(interval);
  }, [loadStatus, loadUsage]);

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

  // Both Claude surfaces use the same "Custom Connector" wizard (Settings
  // -> Connectors -> Add -> Add custom connector) - there is no field in
  // claude_desktop_config.json for a remote, header-authenticated server
  // (that file's mcpServers only supports local command/args servers), so
  // Desktop and claude.ai both go through this UI, not a JSON file.
  const snippets: Record<ClientTarget, { steps: string[]; code: string }> = {
    claude_desktop: {
      steps: [
        "Open Claude Desktop → the menu icon (top-left) → File → Settings → Connectors (or press Ctrl+Comma).",
        "Click \"+ Add\" → \"Add custom connector\". Paste the URL below, click Continue.",
        "Under Authentication choose \"No sign in\", then open \"Request headers\" and add the header below exactly as shown.",
      ],
      code: `URL\nhttps://app.agentsq.co/api/mcp\n\nRequest header\nName: Authorization\nValue: Bearer ${tokenForSnippets}`,
    },
    claude_ai: {
      steps: [
        "On claude.ai, go to Customize → Connectors (Pro/Max) - on Team/Enterprise an Owner adds it once under Organization settings → Connectors first.",
        "Click \"+ Add\" → \"Add custom connector\". Paste the URL below, click Continue.",
        "Under Authentication choose \"No sign in\", then open \"Request headers\" and add the header below exactly as shown.",
      ],
      code: `URL\nhttps://app.agentsq.co/api/mcp\n\nRequest header\nName: Authorization\nValue: Bearer ${tokenForSnippets}`,
    },
    chatgpt: {
      steps: [
        "Go to chatgpt.com/plugins, click the + button, then \"Add custom MCP server\" (requires a plan/workspace with custom connectors enabled).",
        "Enter the server URL below, then add the Authorization header with your token when prompted for authentication details.",
      ],
      code: `URL\nhttps://app.agentsq.co/api/mcp\n\nAuthorization header\nBearer ${tokenForSnippets}`,
    },
  };


  const active = snippets[activeClient];
  const isConnected = !!status?.connected && !!status?.lastUsedAt;
  const isWaiting = !!status?.connected && !status?.lastUsedAt;

  return (
    <div className="max-w-3xl space-y-5">
      <div
        className={`flex items-center gap-3 rounded-xl border p-4 shadow-sm ${
          isConnected
            ? "border-positive/40 bg-positive/10"
            : isWaiting
              ? "border-warning/40 bg-warning/10"
              : "border-border bg-surface"
        }`}
      >
        <div
          className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
            isConnected ? "bg-positive/20" : isWaiting ? "bg-warning/20" : "bg-bg"
          }`}
        >
          {isConnected && (
            <>
              <span className="absolute inset-0 rounded-full bg-positive/40 animate-ping" />
              <span className="absolute -inset-2 rounded-full border border-positive/30 animate-ping [animation-duration:2s]" />
            </>
          )}
          {isConnected ? (
            <CheckCircle2 className="relative h-5 w-5 text-positive" />
          ) : isWaiting ? (
            <Loader2 className="h-5 w-5 animate-spin text-warning" />
          ) : (
            <Plug className="h-5 w-5 text-muted" />
          )}
        </div>
        <div>
          <div className={`text-sm font-semibold ${isConnected ? "text-positive-ink" : isWaiting ? "text-warning-ink" : "text-ink"}`}>
            {isConnected ? "Connected" : isWaiting ? "Waiting for first connection" : `Not set up yet for ${brand}`}
          </div>
          <p className="mt-0.5 text-xs text-muted">
            {isConnected
              ? `Your LLM last checked in ${timeAgo(status?.lastUsedAt)}.`
              : isWaiting
                ? "Token generated - finish the setup below, then ask your LLM a question."
                : "Follow the three steps below to connect your own Claude, Claude.ai, or ChatGPT."}
          </p>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
        <div className="flex items-start gap-3 px-5 py-4">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-bold text-accent">1</span>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-ink">Generate your connection token</h2>
            <p className="mt-0.5 text-xs text-muted">Scoped to {brand} only - your LLM can never see another category&apos;s data.</p>
            {revealedToken ? (
              <div className="mt-3 space-y-1.5">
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
                className="mt-3 flex items-center gap-1.5 rounded-full bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink transition hover:bg-accent/90 disabled:opacity-50"
              >
                {generating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {status?.connected ? "Generate a new token" : "Generate token"}
              </button>
            )}
            {error && <p className="mt-1.5 text-[11px] text-warning">{error}</p>}
          </div>
        </div>

        <div className="flex items-start gap-3 border-t border-border px-5 py-4">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-bold text-accent">2</span>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-ink">Connect your LLM</h2>
            <div className="mt-2 flex gap-1.5">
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
            {(activeClient === "claude_desktop" || activeClient === "claude_ai") && (
              <div className="mt-3 rounded-md border border-border bg-bg px-3 py-2">
                <p className="text-[11px] font-medium text-ink">No &quot;No sign-in&quot; option, or Claude tries to register an OAuth client?</p>
                <p className="mt-0.5 text-[11px] text-muted">
                  Some Claude plans only show a URL field and attempt OAuth automatically - this server doesn&apos;t support OAuth on purpose. Use
                  this URL instead, with the token built in, so there&apos;s nothing else to configure:
                </p>
                <pre className="mt-1.5 overflow-x-auto rounded border border-border bg-surface px-2.5 py-2 text-[11px] text-ink">{`https://app.agentsq.co/api/mcp?token=${tokenForSnippets}`}</pre>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-start gap-3 border-t border-border px-5 py-4">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-bold text-accent">3</span>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-ink">Verify</h2>
            <p className="mt-0.5 text-xs text-muted">
              Ask your LLM something like &ldquo;Use the Agent Squared tools to check our visibility overview.&rdquo; The banner above flips to
              Connected automatically within a few seconds of its first real call - no need to refresh this page.
            </p>
          </div>
        </div>
      </div>

      {status?.connected && usage && usage.length > 0 && (
        <div className="rounded-xl border border-border bg-surface p-4 shadow-sm">
          <h2 className="text-sm font-semibold text-ink">Recent activity</h2>
          <p className="mt-0.5 text-xs text-muted">
            What your own LLM has actually asked for - a short preview only, never the full answer. Clears automatically after 30 days.
          </p>
          <ul className="mt-3 space-y-2">
            {usage.map((u, i) => (
              <li key={i} className="flex items-start justify-between gap-3 rounded-md border border-border bg-bg px-3 py-2 text-xs">
                <div className="min-w-0">
                  <span className="font-medium text-ink">{u.tool}</span>
                  {u.preview && <span className="ml-1.5 text-muted">{u.preview}</span>}
                </div>
                <span className="shrink-0 text-muted">{timeAgo(u.created_at)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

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
