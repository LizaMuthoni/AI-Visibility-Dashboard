import Link from "next/link";

export default function SignInPage() {
  return (
    <main className="min-h-screen bg-bg text-ink">
      <div className="mx-auto flex max-w-md flex-col items-center px-6 py-20">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Sign in</h1>
        <p className="mt-2 text-center text-sm text-muted">
          Authentication isn&apos;t wired up yet - this is a placeholder page.
        </p>

        <form className="mt-8 w-full space-y-4">
          <div>
            <label htmlFor="email" className="mb-1 block text-xs font-medium text-muted">
              Email
            </label>
            <input
              id="email"
              type="email"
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
              placeholder="••••••••"
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
            />
          </div>
          <button
            type="button"
            className="w-full rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-accent-ink transition hover:bg-accent/90"
          >
            Continue
          </button>
        </form>

        <Link href="/" className="mt-6 text-xs text-muted hover:text-ink hover:underline">
          Back to home
        </Link>
      </div>
    </main>
  );
}
