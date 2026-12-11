import Link from "next/link";
import ClientLogo from "@/components/ClientLogo";
import { getBrandTheme } from "@/lib/brandTheme";

/** Overview greeting: the client's logo and colours, a one-line explanation of AgentSq,
 *  and where to go next. Signed-out visitors (the public sample) get no personal welcome. */
export default function WelcomeBanner({
  category,
  brand,
  signedIn,
}: {
  category: string;
  brand: string;
  signedIn: boolean;
}) {
  const theme = getBrandTheme(category);
  const wash = theme.color2
    ? `linear-gradient(120deg, ${theme.color}1f, ${theme.color2}1f)`
    : `linear-gradient(120deg, ${theme.color}1f, ${theme.color}08)`;
  const bar = theme.color2 ? `linear-gradient(90deg, ${theme.color}, ${theme.color2})` : theme.color;

  return (
    <section
      className="relative overflow-hidden rounded-2xl border border-border p-6 md:p-8"
      style={{ backgroundImage: wash, borderColor: `${theme.color}40` }}
    >
      <div aria-hidden className="absolute inset-x-0 top-0 h-1" style={{ background: bar }} />
      <div className="flex flex-col gap-5 md:flex-row md:items-center">
        <ClientLogo src={theme.logo} name={brand} size={64} />
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl font-semibold tracking-tight text-label md:text-3xl">
            {signedIn ? `Welcome, ${brand}` : `${brand} sample report`}
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            AgentSq runs the prompts developers type into coding agents, records which vendor each one installs and every
            page it read, then shows you what to change.
          </p>
        </div>
        {signedIn && (
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
            <Link
              href={`/get-started?category=${encodeURIComponent(category)}`}
              className="inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-medium transition hover:opacity-90"
              style={{ backgroundColor: theme.color, color: theme.onColor }}
            >
              Get started
            </Link>
            <Link
              href={`/context-manager?category=${encodeURIComponent(category)}`}
              className="inline-flex items-center justify-center rounded-lg border border-border bg-surface px-4 py-2 text-sm font-medium text-ink transition hover:bg-bg"
            >
              Open the Context Manager
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
