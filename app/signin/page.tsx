"use client";

import { DEFAULT_CATEGORY } from "@/lib/defaultCategory";
import { safeNext } from "@/lib/safeNext";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
// REQUEST_ACCESS_URL is the app's Request access form; accounts are issued by the team.
import { REQUEST_ACCESS_URL } from "@/lib/marketingSite";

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
      const next = safeNext(searchParams.get("next"));
      const category = typeof json.category === "string" ? json.category : DEFAULT_CATEGORY;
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
    <main className="site-theme min-h-[calc(100vh-4rem)]">
      <div className="mx-auto flex max-w-xl flex-col px-6 py-16 md:py-24">
        <span className="site-tag self-start">Client sign in</span>
        <h1 className="mt-6 text-4xl font-extrabold leading-[1.05] tracking-[-0.03em] text-label md:text-5xl">
          Sign in to <span className="site-hl">AgentSq</span>
        </h1>
        <p className="mt-4 text-base leading-relaxed text-muted">Use the credentials we gave you.</p>

        <form onSubmit={handleSubmit} className="site-card mt-8 w-full space-y-5 p-6 md:p-8">
          <div>
            <label htmlFor="identifier" className="site-mono mb-2 block text-[11px] text-caption">
              Username
            </label>
            <input
              id="identifier"
              type="text"
              autoComplete="username"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              className="site-input"
            />
          </div>
          <div>
            <label htmlFor="password" className="site-mono mb-2 block text-[11px] text-caption">
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="site-input"
            />
          </div>

          {error && <div className="site-error">{error}</div>}

          <button
            type="submit"
            disabled={loading || !identifier.trim() || !password}
            className="site-btn site-btn-primary w-full"
          >
            {loading ? "Signing in…" : "Sign in"}
          </button>
        </form>

        <p className="mt-8 text-sm text-muted">
          No account yet?{" "}
          <a href={REQUEST_ACCESS_URL} className="font-semibold text-ink underline underline-offset-4">
            Request access
          </a>
        </p>

        <Link href="/" className="site-mono mt-4 text-[11px] text-caption hover:text-ink">
          &larr; Back to home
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

