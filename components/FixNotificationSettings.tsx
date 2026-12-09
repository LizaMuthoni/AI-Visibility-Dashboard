"use client";

import { useEffect, useState } from "react";
import { Mail, Loader2 } from "lucide-react";
import type { NotifyMode, NotifySettings } from "@/lib/fixNotifications";

const MODE_LABELS: Record<NotifyMode, string> = {
  immediate: "Straight away",
  daily: "Daily digest",
  off: "Off",
};

/** IMP-08: when and where this login is told a fix needs them (waiting for
 *  approval, a draft back, a retest result). One line, opening to edit. */
export default function FixNotificationSettings({ category }: { category: string }) {
  const [settings, setSettings] = useState<NotifySettings | null>(null);
  const [invited, setInvited] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<NotifyMode>("immediate");
  const [emails, setEmails] = useState("");
  const [slack, setSlack] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/notifications/settings?category=${encodeURIComponent(category)}`)
      .then((res) => res.json())
      .then((json) => {
        if (!json?.ok) return;
        setSettings(json.settings);
        setInvited(json.invited ?? []);
      })
      .catch(() => {});
  }, [category]);

  if (!settings) return null;

  const recipients = settings.emails.length > 0 ? settings.emails : invited;
  const summary =
    settings.mode === "off"
      ? "Fix emails are off."
      : `${MODE_LABELS[settings.mode]}${recipients.length > 0 ? ` to ${recipients.join(", ")}` : ", but no email address yet"}${settings.slack ? ", and Slack if connected" : ""}.`;

  function edit() {
    setMode(settings!.mode);
    setEmails(settings!.emails.join(", "));
    setSlack(settings!.slack);
    setMessage(null);
    setOpen(true);
  }

  async function save() {
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/notifications/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, mode, emails, slack }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setMessage(json?.error || "Couldn't save.");
        return;
      }
      setSettings(json.settings);
      setOpen(false);
    } catch {
      setMessage("Couldn't save.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mb-4 rounded-lg border border-border bg-surface px-4 py-3 text-xs">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Mail className="h-3.5 w-3.5 shrink-0 text-muted" />
        <span className="font-medium text-ink">Fix emails</span>
        <span className="text-muted">When a fix waits for your approval, a draft comes back or a retest finishes: {summary}</span>
        {!open && (
          <button type="button" onClick={edit} className="font-medium text-accent hover:underline">
            Change
          </button>
        )}
      </div>

      {open && (
        <div className="mt-3 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="When to email">
            {(Object.keys(MODE_LABELS) as NotifyMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                aria-pressed={mode === m}
                className={`rounded-full border px-3 py-1 font-medium ${mode === m ? "border-accent bg-accent text-accent-ink" : "border-border bg-bg text-muted hover:text-ink"}`}
              >
                {MODE_LABELS[m]}
              </button>
            ))}
          </div>
          <label className="block">
            <span className="text-muted">Email to (separate with commas). Leave empty to use {invited.length > 0 ? invited.join(", ") : "the people invited"}.</span>
            <input
              type="text"
              value={emails}
              onChange={(e) => setEmails(e.target.value)}
              disabled={mode === "off"}
              placeholder={invited.join(", ") || "you@company.com"}
              className="mt-1 w-full max-w-md rounded-md border border-border bg-bg px-2 py-1.5 text-ink outline-none focus:border-accent disabled:opacity-50"
            />
          </label>
          <label className="flex items-center gap-2 text-ink">
            <input type="checkbox" checked={slack} onChange={(e) => setSlack(e.target.checked)} disabled={mode === "off"} />
            Also post to Slack, if it's connected
          </label>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1 font-medium text-accent-ink hover:bg-accent/90 disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3 w-3 animate-spin" />}
              Save
            </button>
            <button type="button" onClick={() => setOpen(false)} className="text-muted hover:text-ink">
              Cancel
            </button>
            {message && <span className="text-warning">{message}</span>}
          </div>
        </div>
      )}
    </section>
  );
}
