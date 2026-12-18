import { DEFAULT_CATEGORY } from "@/lib/defaultCategory";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import { TableContainer, THead, TBody, TR, TH, TD } from "@/components/Table";
import { DateFilter } from "@/components/DateFilter";
import { RealtimeMetricsListener } from "@/components/RealtimeMetricsListener";
import Collapsible from "@/components/Collapsible";
import InlineFixCard from "@/components/InlineFixCard";
import RequestAgentsButton from "@/components/RequestAgentsButton";
import { getAgents, getOverview } from "@/lib/metrics";
import { getSessionsList, getMetricsComputedAt, getFixes, getEntities } from "@/lib/queries";
import { pickRelevantFixes } from "@/lib/fixMatching";
import { AGENT_REGISTRY, CODING_AGENT_REGISTRY, getAgentInfo, type AgentTier } from "@/lib/agents";
import { pct, truncate } from "@/lib/format";
import { computeModelResults, MIN_MODEL_SESSIONS, UNKNOWN_MODEL } from "@/lib/agentModels";
import { getSession, resolveAllowedAgents } from "@/lib/auth/session";
import { featuresFor } from "@/lib/clientFeaturesServer";

const TIER_COPY: Record<AgentTier, { title: string; path: string; noun: string; note: string; emptyAccess: string }> = {
  "coding-agent": {
    title: "Coding agents",
    path: "/coding-agents",
    noun: "coding agent",
    note: "Real coding agents, each run through its own product runtime with its own search and browsing.",
    emptyAccess: "Ask your admin to assign one or more coding agents to your account.",
  },
  model: {
    title: "AI models",
    path: "/models",
    noun: "AI model",
    note: "Models prompted to act as a coding assistant. These are not the real coding-agent products. New runs have stopped, so these results come from earlier studies.",
    emptyAccess: "Ask your admin to assign one or more AI models to your account.",
  },
};

/** JA-05: the AgentSq Plugin and Sandbox live inside Coding agents in the client menu. */
function CodingAgentTools({ category, sandbox }: { category: string; sandbox: boolean }) {
  const tools = [
    { href: "/agentsq-plugin", label: "AgentSq Plugin", text: "bring these results and fixes into your own Claude or ChatGPT" },
    ...(sandbox ? [{ href: "/agentsq-sandbox", label: "AgentSq Sandbox", text: "run a study prompt in your own LLM and compare" }] : []),
  ];
  return (
    <p className="mb-4 text-xs text-muted">
      Also in Coding agents:{" "}
      {tools.map((t, i) => (
        <span key={t.href}>
          {i > 0 && " · "}
          <Link href={`${t.href}?category=${category}`} className="font-medium text-accent hover:underline">
            {t.label}
          </Link>{" "}
          ({t.text})
        </span>
      ))}
    </p>
  );
}

export default async function AgentTierPage({
  tier,
  searchParams,
}: {
  tier: AgentTier;
  searchParams: Promise<{ category?: string; agent?: string; model?: string; from?: string; to?: string }>;
}) {
  const { category = DEFAULT_CATEGORY, agent, model: modelParam, from: fromDate, to: toDate } = await searchParams;
  const copy = TIER_COPY[tier];
  const registry = tier === "coding-agent" ? CODING_AGENT_REGISTRY : AGENT_REGISTRY;

  const session = await getSession();
  const features = await featuresFor(session);
  const tools = tier === "coding-agent" ? <CodingAgentTools category={category} sandbox={features.sandbox} /> : null;
  const allowedIds = new Set(session ? resolveAllowedAgents(session) : registry.map((a) => a.id));
  const allCounts = await getAgents(category);
  const legacyIds =
    tier === "coding-agent" && allowedIds.has("claude-code-sdk") ? ["claude-code"].filter((id) => allCounts.some((a) => a.agent === id)) : [];
  const visibleAgents = [...registry.filter((a) => allowedIds.has(a.id)), ...legacyIds.map(getAgentInfo)];
  const visibleIds = new Set(visibleAgents.map((a) => a.id));

  const agentCounts = allCounts.filter((a) => visibleIds.has(a.agent));
  const countByAgent = new Map(agentCounts.map((a) => [a.agent, a.count]));

  if (visibleAgents.length === 0) {
    return (
      <div className="p-8">
        <PageHeader title={copy.title} meta={`No ${copy.noun}s have been assigned to this account yet.`} />
        {tools}
        <EmptyState title={`No ${copy.noun} access yet`} message={copy.emptyAccess} />
      </div>
    );
  }

  const selectedId = (agent && visibleIds.has(agent) ? agent : undefined) || agentCounts[0]?.agent || visibleAgents[0].id;
  const selected = getAgentInfo(selectedId);
  const selectedCount = countByAgent.get(selectedId) ?? 0;

  const allSessions = selectedCount > 0 ? await getSessionsList(category, undefined, fromDate, toDate) : [];
  const agentSessions = allSessions.filter((s) => s.agent === selectedId);
  // JA-06: one agent's results split by the model (and provider) behind it.
  // Shown for coding agents only; each AI model is already one model.
  // Installs are counted by the tracked product they matched, so "AppsFlyer Protect360" counts as AppsFlyer.
  const entityName = new Map(tier === "coding-agent" && agentSessions.length > 0 ? (await getEntities(category)).map((e) => [e.id, e.name]) : []);
  const modelResults =
    tier === "coding-agent"
      ? computeModelResults(
          agentSessions.map((s) => ({
            model: s.model,
            brand_installed: s.brand_installed,
            brand_mentioned: s.brand_position !== null,
            winner: (s.winner_entity_id && entityName.get(s.winner_entity_id)) || s.winner,
          })),
          selected.vendor
        )
      : [];
  const modelOf = (m: string | null) => m?.trim() || UNKNOWN_MODEL;
  const selectedModel = modelParam && modelResults.some((r) => r.model === modelParam) ? modelParam : null;
  const sessions = selectedModel ? agentSessions.filter((s) => modelOf(s.model) === selectedModel) : agentSessions;
  const agentHref = `${copy.path}?category=${category}&agent=${selectedId}${fromDate ? `&from=${encodeURIComponent(fromDate)}` : ""}${toDate ? `&to=${encodeURIComponent(toDate)}` : ""}`;

  const lastComputed = await getMetricsComputedAt(category);
  const overview = await getOverview(category);
  const fixes = await getFixes(category);
  const relevantFixes = pickRelevantFixes(fixes, ["agent", "model", "mcp", "coding agent", "llm"]);

  return (
    <div className="p-8">
      <PageHeader
        title={copy.title}
        meta={`${agentCounts.length} of ${visibleAgents.length} available ${copy.noun}s have sessions for this category.`}
        right={<RequestAgentsButton category={category} />}
      />
      <p className="-mt-3 mb-4 text-xs text-muted">{copy.note}</p>
      {tools}

      <div className="mb-4 flex flex-wrap gap-2">
        {visibleAgents.map((a) => {
          const count = countByAgent.get(a.id) ?? 0;
          const isActive = a.id === selectedId;
          return (
            <Link
              key={a.id}
              href={`${copy.path}?category=${category}&agent=${a.id}`}
              className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                isActive ? "border-accent bg-accent-soft text-accent" : "border-border bg-surface text-ink hover:border-accent hover:text-accent"
              }`}
            >
              <span>{a.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                  count > 0 ? (isActive ? "bg-accent/20 text-accent" : "bg-positive/15 text-positive") : "bg-border text-muted"
                }`}
              >
                {count > 0 ? count : "no data"}
              </span>
            </Link>
          );
        })}
      </div>

      <div className="mb-6">
        <DateFilter />
      </div>

      <div className="mb-4 flex flex-col gap-2">
        <div>
          <h2 className="text-base font-semibold text-ink">{selected.label}</h2>
          <p className="text-xs text-muted">
            {selected.vendor} · {agentSessions.length} session{agentSessions.length === 1 ? "" : "s"}
          </p>
        </div>
        {lastComputed && <RealtimeMetricsListener category={category} />}
      </div>

      {modelResults.length > 0 && (
        <section className="mb-6">
          <div className="mb-2">
            <h3 className="text-sm font-semibold text-ink">Results by model</h3>
            <p className="text-xs text-muted">
              The model and provider behind {selected.label} in each session, and how often it installed {overview?.brand_name ?? "your product"}. Click a
              model to see its sessions.
            </p>
          </div>
          <TableContainer>
            <THead>
              <TR>
                <TH>Model</TH>
                <TH>Provider</TH>
                <TH className="text-right">Sessions</TH>
                <TH className="text-right">Installed</TH>
                <TH className="text-right">Considered</TH>
                <TH className="text-right">Not considered</TH>
                <TH>Installed most</TH>
              </TR>
            </THead>
            <TBody>
              {modelResults.map((r) => {
                const active = r.model === selectedModel;
                return (
                  <TR key={r.model} className={active ? "bg-accent-soft/40" : undefined}>
                    <TD>
                      <Link
                        href={active ? agentHref : `${agentHref}&model=${encodeURIComponent(r.model)}`}
                        aria-current={active ? "true" : undefined}
                        className="font-mono text-xs font-medium text-accent hover:underline"
                      >
                        {r.model}
                      </Link>
                    </TD>
                    <TD className="text-xs text-muted">{r.provider}</TD>
                    <TD className="text-right text-xs tabular-nums">
                      {r.n_sessions}
                      {!r.enough && <span className="block text-[10px] text-caption">early</span>}
                    </TD>
                    <TD className="text-right text-xs font-semibold tabular-nums text-ink">{pct(r.installed_pct)}</TD>
                    <TD className="text-right text-xs tabular-nums">{pct(r.considered_pct)}</TD>
                    <TD className="text-right text-xs tabular-nums">{pct(r.not_considered_pct)}</TD>
                    <TD className="text-xs">{r.top_install ? `${r.top_install.name} ${pct(r.top_install.pct)}` : "-"}</TD>
                  </TR>
                );
              })}
            </TBody>
          </TableContainer>
          <p className="mt-1 text-[11px] text-caption">
            &quot;Early&quot; marks models with fewer than {MIN_MODEL_SESSIONS} sessions: read their rates as a first sign, not a result.
          </p>
        </section>
      )}

      {selectedModel && (
        <div className="mb-3 flex items-center gap-2 text-xs text-muted">
          <span>
            Showing {sessions.length} session{sessions.length === 1 ? "" : "s"} on <span className="font-mono text-ink">{selectedModel}</span>
          </span>
          <Link href={agentHref} className="font-medium text-accent hover:underline">
            Show all models
          </Link>
        </div>
      )}

      {sessions.length === 0 ? (
        <EmptyState
          title={fromDate || toDate ? "No data in this date range" : `No data yet for this ${copy.noun}`}
          message={
            fromDate || toDate
              ? "Try adjusting your date filter or running the agent."
              : `This ${copy.noun} hasn't been run for this category yet - it'll populate here once sessions are ingested for it.`
          }
        />
      ) : (
        <TableContainer>
          <THead>
            <TR>
              <TH className="w-40">Session</TH>
              <TH className="w-28">Vertical</TH>
              <TH>Prompt</TH>
              {tier === "coding-agent" && <TH className="w-40">Model</TH>}
              <TH className="w-32">Asked At</TH>
              <TH className="w-36">Installed</TH>
              <TH className="w-20 text-right">Sources</TH>
            </TR>
          </THead>
          <TBody>
            {sessions.map((s) => (
              <TR key={s.session_id}>
                <TD>
                  <Link
                    href={`/sessions/${s.session_id}?category=${category}`}
                    className="font-mono text-xs font-medium text-accent hover:underline"
                  >
                    {s.session_id}
                  </Link>
                </TD>
                <TD className="text-xs text-muted">{s.vertical}</TD>
                <TD className="text-xs">{truncate(s.prompt, 70)}</TD>
                {tier === "coding-agent" && <TD className="font-mono text-[11px] text-muted">{modelOf(s.model)}</TD>}
                <TD className="text-xs text-muted">
                  {new Date(s.asked_at).toLocaleDateString()} {new Date(s.asked_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </TD>
                <TD className="text-xs">{s.winner ?? "-"}</TD>
                <TD className="text-right text-xs tabular-nums">{s.n_sources}</TD>
              </TR>
            ))}
          </TBody>
        </TableContainer>
      )}

      {relevantFixes.length > 0 && (
        <div className="mt-6">
          <Collapsible
            title="Relevant fixes"
            meta={
              <Link
                href={`/fixes?category=${category}`}
                className="flex items-center gap-1 text-xs font-medium text-accent hover:underline"
              >
                View fix list
              </Link>
            }
          >
            <div className="space-y-2">
              {relevantFixes.map((f) => (
                <InlineFixCard key={f.id} fix={f} brand={overview?.brand_name ?? category} category={category} />
              ))}
            </div>
          </Collapsible>
        </div>
      )}
    </div>
  );
}
