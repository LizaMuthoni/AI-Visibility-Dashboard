"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Plug, CheckCircle2, X, Loader2 } from "lucide-react";

interface Provider {
  id: string;
  name: string;
  description: string;
  kind: "oauth" | "status" | "apikey" | "token";
  configured: boolean;
  connected: boolean;
  accountLabel: string | null;
  placeholder: string | null;
  extraField: { label: string; placeholder: string } | null;
}

const APIKEY_SAVE_ENDPOINT: Record<string, string> = {
  own_llm: "/api/fixes/own-llm",
  airtable: "/api/fixes/airtable",
};

/** Compact "Connect tools" button + popover (sits beside Build Agent in the
 *  Context Manager footer). Slack starts a real OAuth flow that redirects
 *  all the way through Slack and back, landing here with a success/error
 *  message. Claude/Codex show a live status badge based on whether their
 *  API key is configured on the server. VS Code and MCP both generate a
 *  personal access token (no OAuth app needed) - MCP's lets the client's
 *  own Claude Desktop/Claude.ai/ChatGPT connector/Cursor query Agent
 *  Squared directly, the reverse of "Open Elsewhere". */
export default function ConnectToolsPanel({ category }: { category: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [providers, setProviders] = useState<Provider[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [flash, setFlash] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [apiKeyFormOpenFor, setApiKeyFormOpenFor] = useState<string | null>(null);
  const [apiKeyValue, setApiKeyValue] = useState("");
  const [apiKeyExtraValue, setApiKeyExtraValue] = useState("");
  const [savingApiKey, setSavingApiKey] = useState(false);
  const [apiKeyError, setApiKeyError] = useState<string | null>(null);
  const [generatingToken, setGeneratingToken] = useState<string | null>(null);
  const [revealedToken, setRevealedToken] = useState<{ providerId: string; token: string } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  function loadProviders() {
    setLoadError(null);
    fetch(`/api/integrations?category=${encodeURIComponent(category)}`)
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.ok) {
          setProviders([]);
          setLoadError(json?.error || `Failed to load tools (HTTP ${res.status})`);
          return;
        }
        setProviders(json.providers ?? []);
      })
      .catch((err) => {
        setProviders([]);
        setLoadError(err instanceof Error ? err.message : "Failed to load tools");
      });
  }

  useEffect(() => {
    loadProviders();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category]);

  useEffect(() => {
    const connected = searchParams.get("connected");
    const error = searchParams.get("integration_error");
    if (connected) {
      setExpanded(true);
      setFlash({ type: "success", message: `Connected to ${connected.charAt(0).toUpperCase()}${connected.slice(1).replace("-", " ")}!` });
      loadProviders();
    } else if (error) {
      setExpanded(true);
      setFlash({ type: "error", message: error });
    }
    if (connected || error) {
      const url = new URL(window.location.href);
      url.searchParams.delete("connected");
      url.searchParams.delete("integration_error");
      router.replace(url.pathname + url.search);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  async function handleDisconnect(providerId: string) {
    await fetch(`/api/integrations/${providerId}/disconnect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category }),
    });
    loadProviders();
  }

  async function handleSaveApiKey(providerId: string) {
    if (!apiKeyValue.trim() || savingApiKey) return;
    setSavingApiKey(true);
    setApiKeyError(null);
    try {
      const endpoint = APIKEY_SAVE_ENDPOINT[providerId];
      const provider = providers.find((p) => p.id === providerId);
      const body: Record<string, string> = { category, apiKey: apiKeyValue.trim() };
      if (provider?.extraField) body.baseId = apiKeyExtraValue.trim();
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setApiKeyError(json?.error || "Failed to save key");
        return;
      }
      setApiKeyValue("");
      setApiKeyExtraValue("");
      setApiKeyFormOpenFor(null);
      setFlash({ type: "success", message: `Connected ${provider?.name ?? providerId}!` });
      loadProviders();
    } catch (err) {
      setApiKeyError((err as Error).message);
    } finally {
      setSavingApiKey(false);
    }
  }

  async function handleGenerateToken(providerId: string) {
    setGeneratingToken(providerId);
    try {
      const res = await fetch(`/api/integrations/${providerId}/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setFlash({ type: "error", message: json?.error || "Failed to generate token" });
        return;
      }
      setRevealedToken({ providerId, token: json.token });
      loadProviders();
    } finally {
      setGeneratingToken(null);
    }
  }

  const connectedCount = providers.filter((p) => p.connected).length;

  return (
    <div className="relative inline-block">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-medium text-ink transition hover:border-accent hover:text-accent"
      >
        <Plug className="h-3.5 w-3.5" />
        Connect tools
        <span className="text-muted">
          {connectedCount}/{providers.length || 7}
        </span>
      </button>

      {expanded && (
        <div className="absolute bottom-full left-0 z-20 mb-2 flex max-h-[min(75vh,520px)] w-[min(90vw,560px)] flex-col rounded-lg border border-border bg-popover shadow-xl">
          {flash && (
            <div
              className={`flex shrink-0 items-center gap-2 border-b border-border px-4 py-2 text-xs font-medium ${
                flash.type === "success" ? "bg-positive/10 text-positive" : "bg-warning/10 text-warning"
              }`}
            >
              {flash.type === "success" && <CheckCircle2 className="h-3.5 w-3.5" />}
              {flash.message}
              <button type="button" onClick={() => setFlash(null)} className="ml-auto">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {loadError ? (
            <div className="p-4 text-center">
              <p className="mb-2 text-xs text-warning">{loadError}</p>
              <button
                type="button"
                onClick={loadProviders}
                className="rounded-full border border-border px-2.5 py-1 text-[11px] font-medium text-muted hover:text-ink"
              >
                Retry
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 overflow-y-auto p-3 sm:grid-cols-2">
              {providers.map((p) => (
              <div key={p.id} className="flex items-start gap-2 rounded-lg border border-border bg-bg p-2.5">
                <CheckCircle2
                  className={`mt-0.5 h-4 w-4 shrink-0 ${p.connected ? "text-positive" : "text-muted"}`}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-medium text-ink">{p.name}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                        p.connected ? "bg-positive/15 text-positive" : "bg-border text-muted"
                      }`}
                    >
                      {p.connected ? "Connected" : "Not connected"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted">
                    {p.connected && p.accountLabel ? `${p.accountLabel} - ` : ""}
                    {p.description}
                  </p>
                  <div className="mt-1.5">
                    {p.kind === "status" ? (
                      <span className="text-[11px] text-muted">
                        {p.connected ? "Detected from server config" : "Coming soon"}
                      </span>
                    ) : revealedToken?.providerId === p.id && p.id === "mcp" ? (
                      <div className="space-y-1">
                        <code className="block break-all rounded border border-warning/40 bg-warning-soft px-2 py-1 text-[10px] font-medium text-warning-ink">
                          {revealedToken.token}
                        </code>
                        <p className="text-[10px] text-muted">Copy this now - it won&apos;t be shown again.</p>
                        <p className="text-[10px] font-medium text-ink">Claude Desktop (claude_desktop_config.json):</p>
                        <pre className="overflow-x-auto rounded border border-border bg-bg px-2 py-1.5 text-[10px] text-ink">
                          {JSON.stringify(
                            {
                              mcpServers: {
                                "agent-squared": {
                                  url: "https://app.agentsq.co/api/mcp",
                                  headers: { Authorization: `Bearer ${revealedToken.token}` },
                                },
                              },
                            },
                            null,
                            2
                          )}
                        </pre>
                        <p className="text-[10px] font-medium text-ink">Claude.ai / ChatGPT connectors:</p>
                        <p className="text-[10px] text-muted">
                          Settings → Connectors → Add custom connector. URL: https://app.agentsq.co/api/mcp, header Authorization: Bearer{" "}
                          {revealedToken.token}
                        </p>
                        <button
                          type="button"
                          onClick={() => setRevealedToken(null)}
                          className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted hover:text-ink"
                        >
                          Done
                        </button>
                      </div>
                    ) : revealedToken?.providerId === p.id ? (
                      <div className="space-y-1">
                        <code className="block break-all rounded border border-warning/40 bg-warning-soft px-2 py-1 text-[10px] font-medium text-warning-ink">
                          {revealedToken.token}
                        </code>
                        <p className="text-[10px] text-muted">Copy this now - it won't be shown again. To use it in VS Code:</p>
                        <ol className="list-decimal space-y-0.5 pl-4 text-[10px] text-muted">
                          <li>
                            Install the free <span className="font-medium text-ink">REST Client</span> extension
                            (by Huachao Mao).
                          </li>
                          <li>Create a file named anything ending in .http and paste:</li>
                        </ol>
                        <pre className="overflow-x-auto rounded border border-border bg-bg px-2 py-1.5 text-[10px] text-ink">
{`POST https://app.agentsq.co/api/context-manager
Authorization: Bearer ${revealedToken.token}
Content-Type: application/json

{ "message": "What's our top fix right now?" }`}
                        </pre>
                        <p className="text-[10px] text-muted">Click "Send Request" above the POST line to run it.</p>
                        <button
                          type="button"
                          onClick={() => setRevealedToken(null)}
                          className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted hover:text-ink"
                        >
                          Done
                        </button>
                      </div>
                    ) : p.connected ? (
                      <button
                        type="button"
                        onClick={() => handleDisconnect(p.id)}
                        className="text-[11px] font-medium text-muted underline hover:text-ink"
                      >
                        Disconnect
                      </button>
                    ) : p.kind === "apikey" ? (
                      apiKeyFormOpenFor === p.id ? (
                        <div className="space-y-1.5">
                          <input
                            type="password"
                            value={apiKeyValue}
                            onChange={(e) => setApiKeyValue(e.target.value)}
                            placeholder={p.placeholder ?? undefined}
                            className="w-full rounded-md border border-border bg-surface px-2 py-1 text-[11px] text-ink outline-none focus:border-accent"
                          />
                          {p.extraField && (
                            <input
                              type="text"
                              value={apiKeyExtraValue}
                              onChange={(e) => setApiKeyExtraValue(e.target.value)}
                              placeholder={p.extraField.placeholder}
                              aria-label={p.extraField.label}
                              className="w-full rounded-md border border-border bg-surface px-2 py-1 text-[11px] text-ink outline-none focus:border-accent"
                            />
                          )}
                          {apiKeyError && <p className="text-[10px] text-warning">{apiKeyError}</p>}
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleSaveApiKey(p.id)}
                              disabled={!apiKeyValue.trim() || (!!p.extraField && !apiKeyExtraValue.trim()) || savingApiKey}
                              className="flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-ink hover:bg-accent/90 disabled:opacity-50"
                            >
                              {savingApiKey && <Loader2 className="h-3 w-3 animate-spin" />}
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setApiKeyFormOpenFor(null);
                                setApiKeyError(null);
                              }}
                              className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted hover:text-ink"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setApiKeyFormOpenFor(p.id);
                            setApiKeyValue("");
                            setApiKeyExtraValue("");
                            setApiKeyError(null);
                          }}
                          className="inline-block rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-ink hover:bg-accent/90"
                        >
                          Connect
                        </button>
                      )
                    ) : p.kind === "token" ? (
                      <button
                        type="button"
                        onClick={() => handleGenerateToken(p.id)}
                        disabled={generatingToken === p.id}
                        className="flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-ink hover:bg-accent/90 disabled:opacity-50"
                      >
                        {generatingToken === p.id && <Loader2 className="h-3 w-3 animate-spin" />}
                        Generate token
                      </button>
                    ) : p.configured ? (
                      <a
                        href={`/api/integrations/${p.id}/connect?category=${encodeURIComponent(category)}`}
                        className="inline-block rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-ink hover:bg-accent/90"
                      >
                        Connect
                      </a>
                    ) : (
                      <span className="text-[11px] text-muted">Not configured yet</span>
                    )}
                  </div>
                </div>
              </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
