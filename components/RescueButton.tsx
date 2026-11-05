"use client";

import { useState } from "react";
import { LifeBuoy, Loader2, X } from "lucide-react";

const URGENCY_OPTIONS = [
  { value: "low", label: "Whenever", emoji: "🌤️" },
  { value: "medium", label: "This week", emoji: "⏱️" },
  { value: "high", label: "On fire", emoji: "🔥" },
] as const;

/** Fun "Call in the cavalry" button for when a client needs help outside
 *  their own org - fires a help request straight to the Agent Squared team
 *  (see /api/fixes/request-help). Rendered three ways: a floating button on
 *  the Fix list page, inline inside a fix's Track tab, and a big glowing
 *  "neon" CTA for the Stuck tab (already scoped to that fix, so it feels
 *  contextual instead of generic). */
export default function RescueButton({
  category,
  fixTitle,
  variant = "floating",
}: {
  category: string;
  fixTitle?: string | null;
  variant?: "floating" | "inline" | "neon";
}) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [urgency, setUrgency] = useState<(typeof URGENCY_OPTIONS)[number]["value"]>("medium");
  const [contact, setContact] = useState("");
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
        body: JSON.stringify({ category, fixTitle: fixTitle ?? undefined, message, urgency, contact }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json?.error || "Failed to send");
        return;
      }
      setSent(true);
      setMessage("");
      setContact("");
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
      {variant === "floating" ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-6 right-6 z-30 flex items-center gap-2 rounded-full bg-accent px-4 py-2.5 text-sm font-medium text-accent-ink shadow-lg transition hover:scale-105 hover:bg-accent/90"
        >
          <LifeBuoy className="h-4 w-4" />
          Call in the cavalry
        </button>
      ) : variant === "neon" ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex items-center gap-3 rounded-full bg-warning px-10 py-5 text-lg font-bold text-warning-ink shadow-[0_0_18px_var(--k-warning),0_0_40px_var(--k-warning)] transition hover:scale-105 hover:shadow-[0_0_25px_var(--k-warning),0_0_60px_var(--k-warning)] animate-pulse"
        >
          <LifeBuoy className="h-6 w-6" />
          Call in the cavalry
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex items-center gap-1.5 rounded-md border border-border bg-bg px-2.5 py-1.5 text-xs font-medium text-ink transition hover:border-accent hover:text-accent"
        >
          <LifeBuoy className="h-3.5 w-3.5" />
          Call in the cavalry
        </button>
      )}

      {open && (
        <>
          <div className="fixed inset-0 z-40 bg-black/30" onClick={() => !sending && setOpen(false)} aria-hidden="true" />
          <div
            role="dialog"
            aria-label="Request help"
            className="fixed left-1/2 top-1/2 z-50 w-full max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-lg border border-border bg-popover p-4 shadow-2xl"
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

                <div className="mb-2">
                  <label className="mb-1 block text-[11px] font-medium text-ink">How urgent is this?</label>
                  <div className="flex gap-1.5">
                    {URGENCY_OPTIONS.map((o) => (
                      <button
                        key={o.value}
                        type="button"
                        onClick={() => setUrgency(o.value)}
                        className={`flex-1 rounded-md border px-2 py-1.5 text-[11px] font-medium transition ${
                          urgency === o.value
                            ? "border-accent bg-accent-soft text-accent"
                            : "border-border bg-bg text-muted hover:text-ink"
                        }`}
                      >
                        {o.emoji} {o.label}
                      </button>
                    ))}
                  </div>
                </div>

                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  rows={3}
                  placeholder="What do you need help with?"
                  className="w-full resize-none rounded-md border border-border bg-bg px-2.5 py-1.5 text-sm text-ink placeholder-muted outline-none focus:border-accent"
                />

                <input
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder="Best way to reach you (email, Slack handle...) - optional"
                  className="mt-2 w-full rounded-md border border-border bg-bg px-2.5 py-1.5 text-xs text-ink placeholder-muted outline-none focus:border-accent"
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
