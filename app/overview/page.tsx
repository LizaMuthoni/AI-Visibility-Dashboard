import Link from "next/link";
import { ArrowRight, MessageSquareText, Users, Globe2, ListChecks, FlaskConical, Compass, FileText } from "lucide-react";
import AssistantEntry from "@/components/AssistantEntry";
import StatTile from "@/components/StatTile";
import VisibilityBar from "@/components/VisibilityBar";
import TagChip from "@/components/TagChip";
import EmptyState from "@/components/EmptyState";
import Collapsible from "@/components/Collapsible";
import WelcomeBanner from "@/components/WelcomeBanner";
import DataFreshness from "@/components/DataFreshness";
import VisibilityRadar from "@/components/VisibilityRadar";
import InlineFixCard from "@/components/InlineFixCard";
import { OverviewBriefing, ResultSplit, AgentScorecard, WhyNotPicked, type ScoreRow } from "@/components/OverviewSections";
import {
  getOverview,
  getVisibility,
  getVisibilityByVertical,
  getSources,
  getAgents,
  getTagSummary,
} from "@/lib/metrics";
import { getVerticals, getFixes, getMetricsComputedAt, getEntities, getBrandOutcomeMetrics } from "@/lib/queries";
import { getOverviewInsights } from "@/lib/overviewInsights";
import { CODING_AGENT_REGISTRY, AGENT_REGISTRY } from "@/lib/agents";
import { getBrandTheme } from "@/lib/brandTheme";
import { pct } from "@/lib/format";
import { currentGroup } from "@/lib/agentGroupServer";
import { getSession } from "@/lib/auth/session";
import { GROUP_LABELS } from "@/lib/agentGroup";

function SectionHead({ id, step, title, text }: { id: string; step: string; title: string; text: string }) {
  return (
    <div id={id} className="scroll-mt-6">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">{step}</div>
      <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-ink">{title}</h2>
      <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted">{text}</p>
    </div>
  );
}

export default async function OverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const { category = "cloudinary" } = await searchParams;
  const group = await currentGroup();
  const signedIn = !!(await getSession());

  const overview = await getOverview(category, group);
  const visibility = await getVisibility(category, group);
  const byVertical = await getVisibilityByVertical(category, group);
  const verticals = await getVerticals(category);
  const sources = await getSources(category, group);
  const allFixes = await getFixes(category);
  const runDate = await getMetricsComputedAt(category);
  const entities = await getEntities(category);
  const outcomes = await getBrandOutcomeMetrics(category, group).catch(() => null);
  const tagSummary = await getTagSummary(category, group).catch(() => []);
  const insights = await getOverviewInsights(category, group).catch(() => null);
  const domainByName = new Map(entities.map((e) => [e.name, e.domains[0] ?? null]));

  if (!overview || overview.n_sessions === 0) {
    return (
      <div className="p-8">
        <EmptyState
          title={`No ${GROUP_LABELS[group].toLowerCase()} data for "${category}" yet`}
          message={`No sessions from ${GROUP_LABELS[group].toLowerCase()} have been ingested for this category. Use the group switch in the sidebar to view the other group, or run ingest + aggregate after a study.`}
        />
      </div>
    );
  }

  const brand = overview.brand_name;
  const noun = GROUP_LABELS[group].toLowerCase();
  const theme = getBrandTheme(category);
  const legacyCount = group === "coding-agent" ? ((await getAgents(category)).find((a) => a.agent === "claude-code")?.count ?? 0) : 0;
  const legacyNote = legacyCount > 0 ? ` · includes ${legacyCount} earlier Claude Code subagent sessions` : "";
  const metaLine = `${GROUP_LABELS[group]} · ${overview.n_sessions} sessions · ${overview.n_questions} buyer questions · ${overview.n_sites_read} sites read${legacyNote}`;

  const verticalBySlug = new Map(verticals.map((v) => [v.slug, v]));
  const topEntities = visibility.slice(0, 14);
  const topSources = sources.slice(0, 8);
  const topFixes = allFixes.slice(0, 5);
  const fixCounts = {
    open: allFixes.filter((f) => f.status === "open").length,
    progress: allFixes.filter((f) => f.status === "in_progress").length,
    done: allFixes.filter((f) => f.status === "done").length,
  };

  const brandFirstIn = (v: (typeof byVertical)[number]) => v.entities.find((e) => e.entity_id === overview.brand_entity_id)?.first_pct ?? 0;
  const winning = byVertical
    .filter((v) => v.brand_rank === 1)
    .map((v) => ({ name: verticalBySlug.get(v.vertical)?.name ?? v.vertical, firstPct: brandFirstIn(v) }))
    .sort((a, b) => b.firstPct - a.firstPct);
  const losing = byVertical
    .filter((v) => v.brand_rank !== 1)
    .map((v) => {
      const top = v.entities.find((e) => e.entity_id !== overview.brand_entity_id) ?? null;
      return {
        name: verticalBySlug.get(v.vertical)?.name ?? v.vertical,
        brandRank: v.brand_rank,
        brandFirstPct: brandFirstIn(v),
        topName: top?.name ?? null,
        topFirstPct: top?.first_pct ?? 0,
      };
    })
    .sort((a, b) => a.brandFirstPct - b.brandFirstPct);
  const topRivalRow = visibility.find((e) => e.entity_id !== overview.brand_entity_id) ?? null;
  const topRival = topRivalRow && (visibility[0]?.entity_id !== overview.brand_entity_id || topRivalRow.first_pct > 0)
    ? { name: topRivalRow.name, firstPct: topRivalRow.first_pct }
    : null;

  const askHref = `/context-manager?category=${category}&ask=${encodeURIComponent(
    `Why are ${noun} not picking ${brand} first, and what should we fix first?`
  )}`;

  const agentRows: ScoreRow[] = (() => {
    const byId = new Map((insights?.perAgent ?? []).map((a) => [a.agent, a]));
    if (group === "coding-agent") {
      const rows: ScoreRow[] = CODING_AGENT_REGISTRY.map((a) => {
        const s = byId.get(a.id);
        return { id: a.id, label: a.label, vendor: a.vendor, sessions: s?.sessions ?? 0, first: s?.first ?? 0, seen: s?.seen ?? 0 };
      });
      const legacy = byId.get("claude-code");
      if (legacy) rows.push({ id: "claude-code", label: "Claude Code subagent (earlier runs)", vendor: "Anthropic", sessions: legacy.sessions, first: legacy.first, seen: legacy.seen });
      return rows;
    }
    return AGENT_REGISTRY.filter((a) => byId.has(a.id)).map((a) => {
      const s = byId.get(a.id)!;
      return { id: a.id, label: a.label, vendor: a.vendor, sessions: s.sessions, first: s.first, seen: s.seen };
    });
  })();

  const goDeeper = [
    { href: askHref, icon: MessageSquareText, title: "Ask the Context Manager", text: `Ask why ${brand} is or is not picked, in plain English, with the evidence behind each answer.` },
    { href: `/competitors?category=${category}`, icon: Users, title: "Competitors", text: "See who wins each scenario and what they do that you do not." },
    { href: `/sources?category=${category}`, icon: Globe2, title: "Sources", text: "The sites agents read before they recommend, and which ones you are missing from." },
    { href: `/prompts?category=${category}`, icon: ListChecks, title: "Prompts", text: "Every buying question we asked, and the result for each one." },
    { href: `/sessions?category=${category}`, icon: FileText, title: "Sessions", text: "Open any single agent run and read its plan, searches and sources." },
    { href: `/experiments?category=${category}`, icon: FlaskConical, title: "Experiments", text: "Test a change and see whether the next answer moves." },
    { href: `/get-started`, icon: Compass, title: "Get started guide", text: "A step-by-step guide to the whole product, from overview to experiments." },
  ];

  return (
    <div className="p-8">
      <WelcomeBanner category={category} brand={brand} signedIn={signedIn} />

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-muted">{metaLine}</div>
        <div className="flex items-center gap-3">
          <AssistantEntry category={category} returnPath={`/overview?category=${category}`} topic="the visibility overview" />
          <DataFreshness computedAt={runDate} />
        </div>
      </div>

      <nav aria-label="On this page" className="mt-4 flex flex-wrap gap-1.5 text-xs">
        {[
          ["#today", "Today"],
          ["#scoreboard", "Scoreboard"],
          ["#why", "Why not picked"],
          ["#fixes", "Fixes"],
          ["#detail", "Visibility detail"],
          ["#deeper", "Go deeper"],
        ].map(([href, label]) => (
          <a key={href} href={href} className="rounded-full border border-border px-3 py-1 text-muted hover:bg-bg hover:text-ink">
            {label}
          </a>
        ))}
      </nav>

      <div className="mt-6 space-y-10">
        <section id="today" className="scroll-mt-6">
          <OverviewBriefing
            category={category}
            brand={brand}
            noun={noun}
            sessions={overview.n_sessions}
            questions={overview.n_questions}
            verticals={byVertical.length}
            firstPct={overview.brand_first_pct}
            seenPct={overview.brand_seen_pct}
            topRival={topRival}
            winning={winning}
            losing={losing}
            fixes={topFixes.map((f) => ({ id: f.id, title: f.title }))}
            fixTotal={allFixes.length}
            askHref={askHref}
          />
        </section>

        <section className="space-y-4">
          <SectionHead
            id="scoreboard"
            step="1 · Scoreboard"
            title={`How ${noun} answered`}
            text={`Each answer is one ${noun === "coding agents" ? "coding agent" : "model"} given a real developer question and asked which service to use. We record who it named first and who it named at all.`}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label="Recommended first" value={pct(overview.brand_first_pct)} accent caption={`How often ${brand} is the number-one recommendation. A recommendation, not an install.`} />
            <StatTile label="Named at all" value={pct(overview.brand_seen_pct)} caption="How often the answer mentions the brand at any position." />
            <StatTile label="Not named" value={pct(Math.max(0, 1 - overview.brand_seen_pct))} caption="Answers that never mention the brand. These are the pure discoverability gaps." />
            <StatTile label="Reads outside your domain" value={pct(overview.pct_reads_not_brand)} caption="Share of pages agents opened that were not on your own domains." />
          </div>

          {insights && (
            <div className="rounded-lg border border-border bg-surface p-4">
              <ResultSplit first={insights.first} behind={insights.namedBehind} none={insights.notNamed} accentColor={theme.color} />
            </div>
          )}

          {agentRows.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-ink">{group === "coding-agent" ? "By coding agent" : "By AI model"}</h3>
              <AgentScorecard rows={agentRows} noun={noun} />
            </div>
          )}

          {outcomes && (
            <Collapsible title="What counts as success">
              <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
                <div>
                  <dt className="font-medium text-ink">Recommended first: {outcomes.recommendedFirst} of {outcomes.sessions} sessions</dt>
                  <dd className="mt-0.5 text-muted">The agent&apos;s plan puts the brand in position 1 and recommends it.</dd>
                </div>
                <div>
                  <dt className="font-medium text-ink">Install-ready: {outcomes.installReady} of {outcomes.sessions} sessions</dt>
                  <dd className="mt-0.5 text-muted">The answer gives a concrete install snippet for the brand. The plan says how to install; nothing was installed.</dd>
                </div>
                <div>
                  <dt className="font-medium text-ink">Installed / task completed: not measured</dt>
                  <dd className="mt-0.5 text-muted">Studies run in plan mode, so no agent executed the plan. These need an agent that carries out the task.</dd>
                </div>
              </dl>
            </Collapsible>
          )}
        </section>

        <section className="space-y-4">
          <SectionHead
            id="why"
            step="2 · Diagnosis"
            title={`Why ${noun} are not picking ${brand}`}
            text="Every answer where the brand was not the number-one pick, broken down by who won, what the agent read and which questions went the other way."
          />
          {insights ? <WhyNotPicked insights={insights} brand={brand} category={category} /> : <EmptyState title="Diagnosis not available yet" message="This needs session-level data for this group." />}
        </section>

        <section className="space-y-4">
          <SectionHead
            id="fixes"
            step="3 · Fixes"
            title="What to fix first"
            text="Each fix is tied to what agents actually did in the sessions above. Work them in order; the first ones are expected to move the most answers."
          />
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="rounded-full border border-border bg-surface px-3 py-1 text-ink">{allFixes.length} fixes in total</span>
            <span className="rounded-full border border-border bg-surface px-3 py-1 text-muted">{fixCounts.open} open</span>
            <span className="rounded-full border border-border bg-surface px-3 py-1 text-muted">{fixCounts.progress} in progress</span>
            <span className="rounded-full border border-border bg-surface px-3 py-1 text-muted">{fixCounts.done} done</span>
            <Link href={`/fixes?category=${category}`} className="ml-auto inline-flex items-center gap-1 font-medium text-accent hover:underline">
              Open the full fix list <ArrowRight size={12} />
            </Link>
          </div>
          {topFixes.length === 0 ? (
            <EmptyState title="Fix list not generated yet" message="Once enough sessions have been analyzed, prioritized fixes will show up here." />
          ) : (
            <div className="space-y-2">
              {topFixes.map((f) => (
                <InlineFixCard key={f.id} fix={f} brand={brand} category={category} />
              ))}
            </div>
          )}
        </section>

        <section className="space-y-4">
          <SectionHead
            id="detail"
            step="4 · Detail"
            title="Visibility detail"
            text="The full ranking, the scenario-by-scenario view and the pages agents read. Open a section to expand it."
          />
          <Collapsible
            defaultOpen
            title="Overall visibility"
            meta={<span className="text-xs text-muted">top {topEntities.length} of {visibility.length} entities</span>}
          >
            <p className="mb-3 text-xs text-muted">
              The dark bar is how often a vendor is the first name in the answer (recommended); the lighter bar behind it is how often it&apos;s
              mentioned at all.
            </p>
            {topEntities.length === 0 ? (
              <EmptyState title="No visibility data yet" message="Ingest sessions for this category to see rankings." />
            ) : (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-[5fr_7fr] lg:items-center">
                <div className="rounded-lg border border-border bg-surface p-3">
                  <VisibilityRadar
                    rows={topEntities.map((e, i) => ({
                      entityId: e.entity_id,
                      name: e.name,
                      domain: domainByName.get(e.name),
                      rank: i + 1,
                      first: e.first_pct * 100,
                      seen: e.seen_pct * 100,
                      sov: e.sov_pct * 100,
                      isBrand: e.entity_id === overview.brand_entity_id,
                    }))}
                  />
                  <p className="mt-2 text-center text-[11px] text-caption">
                    Closer to the centre = named more often · bigger dot = recommended first more often
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-surface p-2">
                  {topEntities.map((e, i) => (
                    <VisibilityBar
                      key={e.entity_id}
                      rank={i + 1}
                      name={e.name}
                      domain={domainByName.get(e.name)}
                      firstPct={e.first_pct}
                      seenPct={e.seen_pct}
                      sovPct={e.sov_pct}
                      highlight={e.entity_id === overview.brand_entity_id}
                      href={`/competitors/${e.entity_id}?category=${category}`}
                    />
                  ))}
                </div>
              </div>
            )}
          </Collapsible>

          <Collapsible defaultOpen title="By vertical">
            {byVertical.length === 0 ? (
              <EmptyState title="No verticals ingested" />
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {byVertical.map((v) => {
                  const meta = verticalBySlug.get(v.vertical);
                  const isTop = v.brand_rank === 1;
                  const badgeStyle = isTop
                    ? "bg-positive/15 text-positive border-positive/30"
                    : v.brand_rank
                    ? "bg-warning/20 text-warning-ink border-warning/40"
                    : "bg-bg text-muted border-border";
                  return (
                    <div key={v.vertical} className="flex flex-col rounded-lg border border-border bg-surface p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-semibold text-ink">{meta?.name ?? v.vertical}</div>
                          {meta?.audience && <div className="text-xs text-muted">{meta.audience}</div>}
                        </div>
                        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium ${badgeStyle}`}>{v.label}</span>
                      </div>
                      {meta?.headline_question && (
                        <p className="mt-2 text-xs italic leading-snug text-muted">&ldquo;{meta.headline_question}&rdquo;</p>
                      )}
                      <div className="mt-3 flex-1 space-y-0.5">
                        {v.entities.slice(0, 6).map((e) => (
                          <VisibilityBar
                            key={e.entity_id}
                            name={e.name}
                            firstPct={e.first_pct}
                            seenPct={e.seen_pct}
                            highlight={e.entity_id === overview.brand_entity_id}
                            compact
                          />
                        ))}
                      </div>
                      <div className="mt-2 text-[11px] text-muted">{v.n_sessions} sessions</div>
                    </div>
                  );
                })}
              </div>
            )}
          </Collapsible>

          <Collapsible
            title="What agents read"
            meta={
              <Link href={`/sources?category=${category}`} className="flex items-center gap-1 text-xs font-medium text-accent hover:underline">
                View all sources <ArrowRight size={12} />
              </Link>
            }
          >
            {topSources.length === 0 ? (
              <EmptyState title="No sources read yet" />
            ) : (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="divide-y divide-border rounded-lg border border-border bg-surface">
                  {topSources.map((s) => (
                    <div key={s.domain} className="flex items-center justify-between gap-3 px-4 py-2.5">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-sm text-ink">{s.domain}</span>
                        <TagChip tag={s.tag} label={s.label} />
                      </div>
                      <span className="shrink-0 text-xs tabular-nums text-muted">{pct(s.pct_sessions)} of sessions</span>
                    </div>
                  ))}
                </div>
                <div className="rounded-lg border border-border bg-surface p-4">
                  <h3 className="text-sm font-semibold text-ink">By type of page</h3>
                  <p className="mt-0.5 text-[11px] text-muted">Share of all sessions in which at least one page of that type was opened.</p>
                  <ul className="mt-3 space-y-2">
                    {tagSummary.slice(0, 8).map((t) => (
                      <li key={t.tag} className="flex items-center gap-2 text-xs">
                        <TagChip tag={t.tag} />
                        <div className="h-1.5 flex-1 rounded-full bg-bg">
                          <div className="h-1.5 rounded-full bg-accent" style={{ width: `${Math.min(100, t.pct_sessions * 100)}%` }} />
                        </div>
                        <span className="w-10 shrink-0 text-right tabular-nums text-muted">{pct(t.pct_sessions)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </Collapsible>
        </section>

        <section className="space-y-4">
          <SectionHead id="deeper" step="5 · Go deeper" title="Where to look next" text="Each page answers one question. Start with the Context Manager if you are not sure." />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {goDeeper.map((c) => (
              <Link key={c.title} href={c.href} className="group flex flex-col rounded-lg border border-border bg-surface p-4 hover:border-accent/50 hover:bg-bg">
                <c.icon size={18} className="text-accent" />
                <div className="mt-2 flex items-center gap-1 text-sm font-semibold text-ink">
                  {c.title} <ArrowRight size={12} className="opacity-0 transition-opacity group-hover:opacity-100" />
                </div>
                <p className="mt-1 text-xs leading-snug text-muted">{c.text}</p>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
