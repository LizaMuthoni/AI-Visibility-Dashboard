import { considered } from "@/lib/outcomes";
import Link from "next/link";
import { ArrowRight, Siren, CheckCircle2, Swords, Wrench } from "lucide-react";
import TagChip from "@/components/TagChip";
import { getBrandTheme } from "@/lib/brandTheme";
import type { OverviewInsights } from "@/lib/overviewInsights";
import { pct } from "@/lib/format";

/** Below this many sessions a percentage swings a lot with one more or one fewer answer. */
export const SMALL_SAMPLE = 30;

export interface BriefingProps {
  category: string;
  brand: string;
  /** "coding agents" or "AI models". */
  noun: string;
  sessions: number;
  questions: number;
  verticals: number;
  firstPct: number;
  seenPct: number;
  topRival: { name: string; firstPct: number } | null;
  winning: { name: string; firstPct: number }[];
  losing: { name: string; brandRank: number | null; brandFirstPct: number; topName: string | null; topFirstPct: number; lostShare: number }[];
  fixes: { id: number; title: string }[];
  fixTotal: number;
  askHref: string;
}

// JA-12: lead with the loss. The headline is how often another product is installed, whatever the brand's score.
function verdictFor(first: number, seen: number, brand: string, noun: string): { headline: string; tone: "good" | "mixed" | "bad" } {
  const lost = pct(Math.max(0, 1 - first));
  const Noun = noun[0].toUpperCase() + noun.slice(1);
  if (first >= 0.5) return { headline: `${Noun} still install something other than ${brand} in ${lost} of answers.`, tone: "good" };
  if (first >= 0.25 || seen >= 0.5) return { headline: `${Noun} install something other than ${brand} in ${lost} of answers.`, tone: "mixed" };
  return { headline: `${Noun} install something other than ${brand} in ${lost} of answers, and most never consider it.`, tone: "bad" };
}

export function OverviewBriefing(p: BriefingProps) {
  const theme = getBrandTheme(p.category);
  const verdict = verdictFor(p.firstPct, p.seenPct, p.brand, p.noun);
  const small = p.sessions < SMALL_SAMPLE;
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface" aria-labelledby="briefing-title">
      <div className="h-1.5 w-full" style={{ background: theme.color2 ? `linear-gradient(90deg, ${theme.color}, ${theme.color2})` : theme.color }} />
      <div className="p-6">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">Here is what we have for you today</div>
        <h2 id="briefing-title" className="mt-1 text-xl font-semibold tracking-tight text-ink">
          {verdict.headline}
        </h2>
        <p className="mt-3 max-w-3xl text-sm leading-relaxed text-ink">
          We gave {p.noun} {p.questions} developer prompts across {p.verticals} use cases ({p.sessions} answers in total) and
          recorded what each one installed. {p.brand} was installed first in <strong>{pct(p.firstPct)}</strong> of the answers. It lost
          the install in <strong>{pct(Math.max(0, 1 - p.firstPct))}</strong>: considered but not installed in{" "}
          <strong>{pct(considered(p.seenPct, p.firstPct))}</strong>, not considered at all in <strong>{pct(Math.max(0, 1 - p.seenPct))}</strong>.
          {p.topRival ? ` ${p.topRival.name} is installed most often (${pct(p.topRival.firstPct)}).` : ""} Below is where you lose and to
          whom, what the agents read, and the fixes most likely to change the next answer.
        </p>

        {small && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-warning/40 bg-warning-soft px-3 py-2 text-xs text-warning-ink">
            <Siren size={14} className="mt-0.5 shrink-0" />
            <span>
              Early read: this is based on {p.sessions} {p.noun} answers. With a sample this small, one answer moves a percentage a lot, so treat the
              numbers as direction rather than precision. A larger run will tighten them.
            </span>
          </div>
        )}

        <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="rounded-lg border border-border bg-bg p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Swords size={15} className="text-rival-ink" /> Where you are losing
            </div>
            {p.losing.length === 0 ? (
              <p className="mt-2 text-xs leading-relaxed text-muted">No use case is clearly lost. Keep watching the trend.</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {p.losing.slice(0, 4).map((l) => (
                  <li key={l.name} className="text-xs leading-snug">
                    <div className="font-medium text-ink">{l.name}</div>
                    {l.lostShare > 0 && <div className="text-rival-ink">{pct(l.lostShare)} of the answers you lose are here</div>}
                    <div className="text-muted">
                      {l.brandRank ? `You rank #${l.brandRank}` : "You are not ranked"} ({pct(l.brandFirstPct)} first)
                      {l.topName ? ` · ${l.topName} wins at ${pct(l.topFirstPct)}` : ""}
                    </div>
                  </li>
                ))}
                {p.losing.length > 4 && <li className="text-[11px] text-muted">+ {p.losing.length - 4} more use cases below</li>}
              </ul>
            )}
          </div>

          <div className="rounded-lg border border-border bg-bg p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Wrench size={15} className="text-accent" /> Start here
            </div>
            {p.fixes.length === 0 ? (
              <p className="mt-2 text-xs leading-relaxed text-muted">The fix list is not generated yet.</p>
            ) : (
              <ol className="mt-2 space-y-2">
                {p.fixes.slice(0, 3).map((f, i) => (
                  <li key={f.id} className="flex gap-2 text-xs leading-snug">
                    <span className="mt-px flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-accent text-[10px] font-semibold text-accent-ink">{i + 1}</span>
                    <span className="text-ink">{f.title}</span>
                  </li>
                ))}
              </ol>
            )}
            <Link href={`/fixes?category=${p.category}`} className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">
              All {p.fixTotal} fixes <ArrowRight size={12} />
            </Link>
          </div>
          <div className="rounded-lg border border-border bg-bg p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink">
              <CheckCircle2 size={15} className="text-muted" /> Where you are still ahead
            </div>
            {p.winning.length === 0 ? (
              <p className="mt-2 text-xs leading-relaxed text-muted">No use case is won outright yet.</p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {p.winning.slice(0, 4).map((w) => (
                  <li key={w.name} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate text-ink">{w.name}</span>
                    <span className="shrink-0 rounded-full bg-neutral-soft px-2 py-0.5 font-medium text-muted">first in {pct(w.firstPct)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          <Link href={p.askHref} className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink hover:opacity-90">
            See why in the Context Manager <ArrowRight size={12} />
          </Link>
          <Link href={`/get-started`} className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-ink hover:bg-bg">
            How to read this page
          </Link>
        </div>
      </div>
    </section>
  );
}

export function ResultSplit({ first, behind, none, accentColor }: { first: number; behind: number; none: number; accentColor: string }) {
  const total = Math.max(1, first + behind + none);
  const seg = (n: number) => `${(n / total) * 100}%`;
  const items = [
    { label: "Installed", n: first, text: "The product the agent chose to install.", style: { background: accentColor } },
    { label: "Considered", n: behind, text: "Mentioned lower in the answer or as an alternative, not installed.", className: "bg-warning" },
    { label: "Not considered", n: none, text: "The answer never mentions you.", className: "bg-rival" },
  ];
  return (
    <div>
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-bg" role="img" aria-label={`Installed ${first}, considered ${behind}, not considered ${none}`}>
        {items.map((i) => (
          <div key={i.label} className={`h-full ${i.className ?? ""}`} style={{ width: seg(i.n), ...(i.style ?? {}) }} />
        ))}
      </div>
      <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {items.map((i) => (
          <div key={i.label} className="flex gap-2">
            <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${i.className ?? ""}`} style={i.style} />
            <div>
              <dt className="text-xs font-semibold text-ink">
                {i.label}: {i.n} <span className="font-normal text-muted">({pct(i.n / total)})</span>
              </dt>
              <dd className="text-[11px] leading-snug text-muted">{i.text}</dd>
            </div>
          </div>
        ))}
      </dl>
    </div>
  );
}

export interface ScoreRow {
  id: string;
  label: string;
  vendor: string;
  sessions: number;
  first: number;
  seen: number;
}

export function AgentScorecard({ rows, noun }: { rows: ScoreRow[]; noun: string }) {
  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <table className="w-full text-left text-xs">
        <thead className="bg-bg text-[11px] uppercase tracking-wide text-muted">
          <tr>
            <th className="px-3 py-2 font-medium">{noun === "coding agents" ? "Coding agent" : "AI model"}</th>
            <th className="px-3 py-2 text-right font-medium">Answers</th>
            <th className="px-3 py-2 text-right font-medium">Installs you</th>
            <th className="px-3 py-2 text-right font-medium">Considers you</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border bg-surface">
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="px-3 py-2">
                <div className="font-medium text-ink">{r.label}</div>
                {r.vendor && <div className="text-[11px] text-muted">{r.vendor}</div>}
              </td>
              {r.sessions === 0 ? (
                <td colSpan={3} className="px-3 py-2 text-right text-muted">
                  Not run yet
                </td>
              ) : (
                <>
                  <td className="px-3 py-2 text-right tabular-nums text-ink">{r.sessions}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink">
                    {pct(r.first / r.sessions)} <span className="text-muted">({r.first})</span>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink">
                    {pct(considered(r.seen, r.first) / r.sessions)} <span className="text-muted">({considered(r.seen, r.first)})</span>
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="border-t border-border bg-bg px-3 py-2 text-[11px] text-muted">
        Rows with only a handful of answers are a first look, not a verdict.
      </p>
    </div>
  );
}

export function WhyNotPicked({ insights, brand, category }: { insights: OverviewInsights; brand: string; category: string }) {
  const lost = insights.lostSessions;
  if (lost === 0) {
    return <p className="text-sm text-muted">Every answer in this group installed {brand}. There is nothing to diagnose yet.</p>;
  }
  const notNamedShare = insights.notNamed / lost;
  const siteShare = insights.ownSiteOpenedInLost / lost;
  const topRival = insights.rivalsPicked[0];
  const maxRival = Math.max(1, ...insights.rivalsPicked.map((r) => r.sessions));

  const diagnosis: string[] = [];
  diagnosis.push(
    notNamedShare >= 0.5
      ? `In ${insights.notNamed} of ${lost} answers where ${brand} was not installed, it was not considered at all. That is a discoverability problem: the agent never came across a reason to include you.`
      : `In ${insights.namedBehind} of ${lost} answers where ${brand} was not installed, it was considered but ranked behind another vendor. That is a persuasion problem: the agent knew you and still preferred someone else.`
  );
  diagnosis.push(
    siteShare < 0.3
      ? `Agents opened ${brand}'s own site in only ${insights.ownSiteOpenedInLost} of those ${lost} answers. They decided from other pages, so third-party listings, comparisons and docs matter more than your homepage.`
      : `Agents opened ${brand}'s own site in ${insights.ownSiteOpenedInLost} of those ${lost} answers and still chose someone else. What they found there is not making the case; compare it with the winners' pages.`
  );
  if (topRival) {
    diagnosis.push(`${topRival.name} took the top spot in ${topRival.sessions} of those ${lost} answers (${pct(topRival.sessions / lost)}).`);
  }

  return (
    <div className="space-y-4">
      <ul className="space-y-1.5 rounded-lg border border-border bg-bg p-4 text-sm leading-relaxed text-ink">
        {diagnosis.map((d) => (
          <li key={d} className="flex gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
            <span>{d}</span>
          </li>
        ))}
      </ul>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-border bg-surface p-4">
          <h3 className="text-sm font-semibold text-ink">Who is installed instead</h3>
          <p className="mt-0.5 text-[11px] text-muted">What the agent installed in the {lost} answers where {brand} was not installed.</p>
          <ul className="mt-3 space-y-2">
            {insights.rivalsPicked.map((r) => (
              <li key={r.name}>
                <div className="flex items-baseline justify-between text-xs">
                  <span className="font-medium text-ink">{r.name}</span>
                  <span className="tabular-nums text-muted">{r.sessions} answers</span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-bg">
                  <div className="h-1.5 rounded-full bg-rival" style={{ width: `${(r.sessions / maxRival) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-lg border border-border bg-surface p-4">
          <h3 className="text-sm font-semibold text-ink">What agents read in those answers</h3>
          <p className="mt-0.5 text-[11px] text-muted">Share of the {lost} answers in which the agent opened at least one page of this type.</p>
          <ul className="mt-3 space-y-2">
            {insights.sourceTypesInLost.length === 0 && <li className="text-xs text-muted">No pages were opened in these answers.</li>}
            {insights.sourceTypesInLost.map((t) => (
              <li key={t.tag} className="flex items-center gap-2 text-xs">
                <TagChip tag={t.tag} />
                <div className="h-1.5 flex-1 rounded-full bg-bg">
                  <div className="h-1.5 rounded-full bg-accent" style={{ width: `${Math.min(100, (t.sessions / lost) * 100)}%` }} />
                </div>
                <span className="w-10 shrink-0 text-right tabular-nums text-muted">{pct(t.sessions / lost)}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {insights.lost.length > 0 && (
        <div className="rounded-lg border border-border bg-surface">
          <div className="border-b border-border px-4 py-3">
            <h3 className="text-sm font-semibold text-ink">Questions where you were not installed</h3>
            <p className="mt-0.5 text-[11px] text-muted">Open one to see the agent&apos;s plan, the pages it read and why it chose the winner.</p>
          </div>
          <ul className="divide-y divide-border">
            {insights.lost.map((l) => (
              <li key={l.sessionId}>
                <Link href={`/sessions/${l.sessionId}?category=${category}`} className="flex items-start justify-between gap-3 px-4 py-2.5 hover:bg-bg">
                  <div className="min-w-0">
                    <div className="line-clamp-2 text-xs font-medium text-ink">{l.question}</div>
                    <div className="mt-0.5 text-[11px] text-muted">
                      {l.agentLabel} · {l.winner ? `installed ${l.winner}` : "nothing installed"} ·{" "}
                      {l.brandPosition ? `${brand} considered ${l.brandPosition === 1 ? "first, not installed" : `at #${l.brandPosition}`}` : `${brand} not considered`}
                    </div>
                  </div>
                  <ArrowRight size={14} className="mt-0.5 shrink-0 text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
