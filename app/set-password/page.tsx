"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { MIN_PASSWORD_LENGTH } from "@/lib/accessRequests";

// Opened from the invite email (J-07). The token in the link works once; on
// success the client is signed in and taken to their dashboard.
function SetPasswordForm() {
  const searchParams = useSearchParams();
  const tokenHash = searchParams.get("token_hash") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/set-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token_hash: tokenHash, password, confirm }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) {
        setError(json?.error || "Something went wrong.");
        return;
      }
      const category = typeof json.category === "string" ? json.category : "";
      // Full navigation so the session cookie set by the response is used.
      if (json.signedIn === false) window.location.href = "/signin";
      else window.location.href = category ? `/overview?category=${encodeURIComponent(category)}` : "/overview";
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-bg text-ink">
      <div className="mx-auto flex max-w-md flex-col items-center px-6 py-20">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Set your password</h1>
        <p className="mt-2 text-center text-sm text-muted">
          Choose the password you&apos;ll use to sign in to AgentSq.
        </p>

        {!tokenHash ? (
          <div className="mt-8 w-full rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
            This page needs the link from your invite email. Open the email and use its button.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-8 w-full space-y-4">
            <div>
              <label htmlFor="password" className="mb-1 block text-xs font-medium text-muted">
                New password
              </label>
              <input
                id="password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
              />
              <p className="mt-1 text-[11px] text-muted">At least {MIN_PASSWORD_LENGTH} characters.</p>
            </div>
            <div>
              <label htmlFor="confirm" className="mb-1 block text-xs font-medium text-muted">
                Confirm password
              </label>
              <input
                id="confirm"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
              />
            </div>

            {error && (
              <div className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">{error}</div>
            )}

            <button
              type="submit"
              disabled={loading || password.length < MIN_PASSWORD_LENGTH || !confirm}
              className="w-full rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-accent-ink transition hover:bg-accent/90 disabled:opacity-50"
            >
              {loading ? "Saving…" : "Set password and sign in"}
            </button>
          </form>
        )}

        <Link href="/signin" className="mt-6 text-xs text-muted hover:text-ink hover:underline">
          Back to sign in
        </Link>
      </div>
    </main>
  );
}

export default function SetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <SetPasswordForm />
    </Suspense>
  );
}
