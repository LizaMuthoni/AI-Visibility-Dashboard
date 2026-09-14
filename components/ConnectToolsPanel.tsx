"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Plug, CheckCircle2, X } from "lucide-react";

interface Provider {
  id: string;
  name: string;
  description: string;
  configured: boolean;
  connected: boolean;
  accountLabel: string | null;
}

const DISMISS_KEY = "geo-radar-context-manager-tools-dismissed";

/** Dismissible "Connect tools" banner + expandable panel. Clicking a tool
 *  starts a real OAuth flow (Slack, Google Drive, Notion, Dropbox, Linear)
 *  that redirects all the way through the provider and back, landing here
 *  with a success/error message. */
export default function ConnectToolsPanel({ category }: { category: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [providers, setProviders] = useState<Provider[]>([]);
  const [dismissed, setDismissed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [flash, setFlash] = useState<{ type: "success" | "error"; message: string } | null>(null);

  function loadProviders() {
    fetch(`/api/integrations?category=${encodeURIComponent(category)}`)
      .then((res) => res.json())
      .then((json) => setProviders(json?.providers ?? []))
      .catch(() => setProviders([]));
  }

  useEffect(() => {
    if (localStorage.getItem(DISMISS_KEY) === "1") setDismissed(true);
    loadProviders();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category]);

  useEffect(() => {
    const connected = searchParams.get("connected");
    const error = searchParams.get("integration_error");
    if (connected) {
      setExpanded(true);
      setDismissed(false);
      setFlash({ type: "success", message: `Connected to ${connected.charAt(0).toUpperCase()}${connected.slice(1).replace("-", " ")}!` });
      loadProviders();
    } else if (error) {
      setExpanded(true);
      setDismissed(false);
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

  function handleDismiss() {
    setDismissed(true);
    localStorage.setItem(DISMISS_KEY, "1");
  }

  async function handleDisconnect(providerId: string) {
    await fetch(`/api/integrations/${providerId}/disconnect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category }),
    });
    loadProviders();
  }

  if (dismissed && !expanded && !flash) {
    return null;
  }

  const connectedCount = providers.filter((p) => p.connected).length;

  return (
    <div className="mb-3 rounded-lg border border-border bg-surface">
      {flash && (
        <div
          className={`flex items-center gap-2 border-b border-border px-4 py-2 text-xs font-medium ${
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

      <div className="flex items-center gap-3 px-4 py-2.5">
        <Plug className="h-4 w-4 shrink-0 text-accent" />
        <p className="flex-1 text-xs text-ink">
          GEO Radar works better connected to all of your tools.{" "}
          <span className="text-muted">{connectedCount}/{providers.length || 5} connected</span>
        </p>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="rounded-full border border-border px-3 py-1 text-xs font-medium text-ink transition hover:border-accent hover:text-accent"
        >
          {expanded ? "Hide tools" : "Connect tools"}
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss"
          className="text-muted transition hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {expanded && (
        <div className="grid grid-cols-1 gap-2 border-t border-border p-3 sm:grid-cols-2">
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
                  {p.connected ? (
                    <button
                      type="button"
                      onClick={() => handleDisconnect(p.id)}
                      className="text-[11px] font-medium text-muted underline hover:text-ink"
                    >
                      Disconnect
                    </button>
                  ) : p.configured ? (
                    <a
                      href={`/api/integrations/${p.id}/connect?category=${encodeURIComponent(category)}`}
                      className="inline-block rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-white hover:bg-accent/90"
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
  );
}
