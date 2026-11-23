"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { DEFAULT_PUBLIC_SITE_ORIGINS } from "@/lib/publicApi";

// The website's Request access form (J-04); accounts are issued by the team.
const REQUEST_ACCESS_URL = `${DEFAULT_PUBLIC_SITE_ORIGINS[0]}/request-access/`;

function SignInForm() {
  const searchParams = useSearchParams();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, password }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) {
        setError(json?.error || "Something went wrong.");
        return;
      }
      const next = searchParams.get("next");
      const category = typeof json.category === "string" ? json.category : "cloudinary";
      // Full navigation (not router.push) so the cookie just set by the
      // login response is guaranteed to be picked up by middleware/server
      // components on the very next request, with no App Router RSC
      // cache/race to worry about.
      window.location.href = next || `/overview?category=${encodeURIComponent(category)}`;
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-bg text-ink">
      <div className="mx-auto flex max-w-md flex-col items-center px-6 py-20">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Sign in to Agent Squared</h1>
        <p className="mt-2 text-center text-sm text-muted">Use the credentials we gave you.</p>

        <form onSubmit={handleSubmit} className="mt-8 w-full space-y-4">
          <div>
            <label htmlFor="identifier" className="mb-1 block text-xs font-medium text-muted">
              Email or client ID
            </label>
            <input
              id="identifier"
              type="text"
              autoComplete="username"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="you@company.com"
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
            />
          </div>
          <div>
            <label htmlFor="password" className="mb-1 block text-xs font-medium text-muted">
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !identifier.trim() || !password}
            className="w-full rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-accent-ink transition hover:bg-accent/90 disabled:opacity-50"
          >
            {loading ? "Signing in…" : "Continue"}
          </button>
        </form>

        <p className="mt-6 text-sm text-muted">
          No account yet?{" "}
          <a href={REQUEST_ACCESS_URL} className="font-medium text-ink underline-offset-2 hover:underline">
            Request access
          </a>
        </p>

        <Link href="/" className="mt-4 text-xs text-muted hover:text-ink hover:underline">
          Back to home
        </Link>
      </div>
    </main>
  );
}

export default function SignInPage() {
  return (
    <Suspense fallback={null}>
      <SignInForm />
    </Suspense>
  );
}

