"use client";

import { useState } from "react";
import { Mail, Loader2 } from "lucide-react";

/** "Request more agents" - small popover on the Agents page letting a
 *  client ask the team to grant access to additional tracked agents.
 *  Emails the team inbox (see /api/agents/request) instead of needing an
 *  admin to notice a client clicked something in the dashboard. */
export default function RequestAgentsButton({ category }: { category: string }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSend() {
    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/agents/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, message }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json?.error || "Failed to send request");
        return;
      }
      setSent(true);
      setMessage("");
      setTimeout(() => {
        setOpen(false);
        setSent(false);
      }, 2500);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-medium text-ink transition hover:border-accent hover:text-accent"
      >
        <Mail className="h-3.5 w-3.5" />
        Request more agents
      </button>
      {open && (
        <div className="absolute right-0 top-full z-30 mt-1.5 w-72 rounded-lg border border-border bg-surface p-3 shadow-xl">
          {sent ? (
            <p className="text-xs text-positive-ink">Sent — the team will follow up.</p>
          ) : (
            <>
              <p className="mb-2 text-xs text-muted">
                Tell us which agents you want tracked and we will set it up.
              </p>
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={3}
                placeholder="e.g. Add Gemini and Mistral coverage"
                className="w-full resize-none rounded-md border border-border bg-bg px-2 py-1.5 text-xs text-ink placeholder-muted outline-none focus:border-accent"
              />
              {error && <p className="mt-1 text-[11px] text-warning">{error}</p>}
              <div className="mt-2 flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted hover:text-ink"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSend}
                  disabled={sending}
                  className="flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-ink hover:bg-accent/90 disabled:opacity-50"
                >
                  {sending && <Loader2 className="h-3 w-3 animate-spin" />}
                  Send request
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
