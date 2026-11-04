"use client";

import { useState } from "react";
import { LifeBuoy, Loader2, X } from "lucide-react";

/** Fun floating "Call in the cavalry" button on the Fix list - for when a
 *  client needs help outside their own org, this fires a help request
 *  straight to the Agent Squared team (see /api/fixes/request-help)
 *  instead of them having to dig up a support email. */
export default function RescueButton({ category, fixTitle }: { category: string; fixTitle?: string | null }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSend() {
    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/fixes/request-help", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, fixTitle: fixTitle ?? undefined, message }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json?.error || "Failed to send");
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
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-6 right-6 z-30 flex items-center gap-2 rounded-full bg-accent px-4 py-2.5 text-sm font-medium text-accent-ink shadow-lg transition hover:scale-105 hover:bg-accent/90"
      >
        <LifeBuoy className="h-4 w-4" />
        Call in the cavalry
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40 bg-black/30" onClick={() => !sending && setOpen(false)} aria-hidden="true" />
          <div
            role="dialog"
            aria-label="Request help"
            className="fixed left-1/2 top-1/2 z-50 w-full max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-lg border border-border bg-surface p-4 shadow-2xl"
          >
            <div className="mb-2 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                <LifeBuoy className="h-4 w-4 text-accent" />
                We will come to the rescue
              </h3>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-md p-1 text-muted transition hover:bg-bg hover:text-ink"
                aria-label="Close"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {sent ? (
              <p className="text-xs text-positive-ink">Sent — the team is on it.</p>
            ) : (
              <>
                <p className="mb-2 text-xs text-muted">
                  No one in-house to ship this fix? Tell us what is going on and the Agent Squared team will step
                  in.
                </p>
                {fixTitle && <p className="mb-2 text-[11px] text-muted">Re: {fixTitle}</p>}
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  rows={4}
                  placeholder="What do you need help with?"
                  className="w-full resize-none rounded-md border border-border bg-bg px-2.5 py-1.5 text-sm text-ink placeholder-muted outline-none focus:border-accent"
                />
                {error && <p className="mt-1 text-[11px] text-warning">{error}</p>}
                <div className="mt-3 flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="rounded-full border border-border px-3 py-1.5 text-xs text-muted hover:text-ink"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSend}
                    disabled={sending}
                    className="flex items-center gap-1 rounded-full bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink hover:bg-accent/90 disabled:opacity-50"
                  >
                    {sending && <Loader2 className="h-3 w-3 animate-spin" />}
                    Send SOS
                  </button>
                </div>
              </>
            )}
          </div>
        </>
      )}
    </>
  );
}
