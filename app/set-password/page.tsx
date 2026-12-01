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
    <main className="site-theme min-h-[calc(100vh-4rem)]">
      <div className="mx-auto flex max-w-xl flex-col px-6 py-16 md:py-24">
        <span className="site-tag self-start">Invite</span>
        <h1 className="mt-6 text-4xl font-extrabold leading-[1.05] tracking-[-0.03em] text-label md:text-5xl">
          Set your <span className="site-hl">password</span>
        </h1>
        <p className="mt-4 text-base leading-relaxed text-muted">
          Choose the password you&apos;ll use to sign in to AgentSq.
        </p>

        {!tokenHash ? (
          <div className="site-error mt-8 w-full">
            This page needs the link from your invite email. Open the email and use its button.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="site-card mt-8 w-full space-y-5 p-6 md:p-8">
            <div>
              <label htmlFor="password" className="site-mono mb-2 block text-[11px] text-caption">
                New password
              </label>
              <input
                id="password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="site-input"
              />
              <p className="mt-1.5 text-[11px] text-muted">At least {MIN_PASSWORD_LENGTH} characters.</p>
            </div>
            <div>
              <label htmlFor="confirm" className="site-mono mb-2 block text-[11px] text-caption">
                Confirm password
              </label>
              <input
                id="confirm"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className="site-input"
              />
            </div>

            {error && <div className="site-error">{error}</div>}

            <button
              type="submit"
              disabled={loading || password.length < MIN_PASSWORD_LENGTH || !confirm}
              className="site-btn site-btn-primary w-full"
            >
              {loading ? "Saving…" : "Set password and sign in"}
            </button>
          </form>
        )}

        <Link href="/signin" className="site-mono mt-8 text-[11px] text-caption hover:text-ink">
          &larr; Back to sign in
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
